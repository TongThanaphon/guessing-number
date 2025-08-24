use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
};

use axum::{
    Router,
    extract::{
        State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    response::IntoResponse,
    routing::get,
};
use futures::{SinkExt, StreamExt};
use rand::Rng;
use serde::{Deserialize, Serialize};
use tokio::{net::TcpListener, sync::mpsc};
use tracing::info;

#[derive(Debug)]
struct GameState {
    secret_number: i32,
    players: HashMap<String, mpsc::UnboundedSender<Message>>,
}

impl GameState {
    fn new() -> Self {
        Self {
            secret_number: rand::rng().random_range(1..=100),
            players: HashMap::new(),
        }
    }

    fn reset(&mut self) {
        self.secret_number = rand::rng().random_range(1..=100);
    }
}

type SharedState = Arc<Mutex<GameState>>;

#[derive(Deserialize)]
#[serde(tag = "type")]
enum ClientAction {
    Join { player: String },
    Guess { value: i32 },
}

#[derive(Serialize)]
enum ServerAction {
    PlayerJoined { player: String },
    GuessResult { result: String },
    Winner { player: String, number: i32 },
    NewRound { range: (i32, i32) },
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_max_level(tracing::Level::DEBUG)
        .init();

    let state = Arc::new(Mutex::new(GameState::new()));

    let app = Router::new().route("/ws", get(handle_ws)).with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], 3001));
    let listener = TcpListener::bind(addr).await.unwrap();

    info!("Server listening on port {}", 3001);

    axum::serve(listener, app.into_make_service())
        .await
        .unwrap();
}

async fn handle_ws(ws: WebSocketUpgrade, State(state): State<SharedState>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(socket: WebSocket, state: SharedState) {
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();

    let mut player_name = None;

    let send_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if sender.send(msg).await.is_err() {
                break;
            }
        }
    });

    while let Some(Ok(msg)) = receiver.next().await {
        if let Message::Text(text) = msg {
            if let Ok(action) = serde_json::from_str::<ClientAction>(&text) {
                match action {
                    ClientAction::Join { player } => {
                        player_name = Some(player.clone());

                        let mut game_state = state.lock().unwrap();

                        game_state.players.insert(player.clone(), tx.clone());

                        broadcast(&game_state.players, &ServerAction::PlayerJoined { player });
                    }
                    ClientAction::Guess { value } => {
                        let mut game_state = state.lock().unwrap();

                        if let Some(ref player) = player_name {
                            if value != game_state.secret_number {
                                let result = if value < game_state.secret_number {
                                    "too low"
                                } else {
                                    "too high"
                                };

                                if let Some(sender) = game_state.players.get(player) {
                                    let _ = sender.send(Message::Text(
                                        serde_json::to_string(&ServerAction::GuessResult {
                                            result: result.to_string(),
                                        })
                                        .unwrap()
                                        .into(),
                                    ));
                                }
                            } else {
                                broadcast(
                                    &game_state.players,
                                    &ServerAction::Winner {
                                        player: player.clone(),
                                        number: value,
                                    },
                                );

                                game_state.reset();

                                broadcast(
                                    &game_state.players,
                                    &ServerAction::NewRound { range: (1, 100) },
                                );
                            }
                        }
                    }
                }
            }
        }
    }

    send_task.abort();
}

fn broadcast(players: &HashMap<String, mpsc::UnboundedSender<Message>>, msg: &ServerAction) {
    let text = serde_json::to_string(msg).unwrap();

    for sender in players.values() {
        let _ = sender.send(Message::Text(text.clone().into()));
    }
}
