use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
};

use axum::{
    Router,
    extract::{State, WebSocketUpgrade, ws::WebSocket},
    response::IntoResponse,
    routing::get,
};
use futures::{SinkExt, StreamExt};
use rand::Rng;
use serde::{Deserialize, Serialize};
use tokio::{net::TcpListener, sync::broadcast};
use tracing::{Level, info};

struct Player {
    sender: broadcast::Sender<String>,
    ready: bool,
}

struct GameState {
    number: u32,
    players: HashMap<String, Player>,
    game_started: bool,
    current_turn: Option<String>,
    player_order: Vec<String>,
}

impl GameState {
    fn new() -> Self {
        Self {
            number: 0,
            players: HashMap::new(),
            game_started: false,
            current_turn: None,
            player_order: Vec::new(),
        }
    }

    fn random_number(&self) -> u32 {
        rand::rng().random_range(1..=100)
    }

    fn add_player(
        &mut self,
        name: String,
        sender: broadcast::Sender<String>,
    ) -> Result<(), String> {
        if self.players.len() >= 2 {
            return Err("Game is full".to_string());
        }

        if self.players.contains_key(&name) {
            return Err("Player name already taken".to_string());
        }

        self.players.insert(
            name.clone(),
            Player {
                sender,
                ready: false,
            },
        );

        // Add player to order for turn-based gameplay
        self.player_order.push(name);
        Ok(())
    }

    fn set_player_ready(&mut self, name: &str, ready: bool) -> Result<(), String> {
        if let Some(player) = self.players.get_mut(name) {
            player.ready = ready;
            Ok(())
        } else {
            Err("Player not found".to_string())
        }
    }

    fn all_players_ready(&self) -> bool {
        self.players.len() == 2 && self.players.values().all(|p| p.ready)
    }

    fn start_game(&mut self) {
        if self.all_players_ready() {
            self.number = self.random_number();
            self.game_started = true;
            // Set first player's turn
            if !self.player_order.is_empty() {
                self.current_turn = Some(self.player_order[0].clone());
            }
        }
    }

    fn next_turn(&mut self) {
        if let Some(current_player) = &self.current_turn {
            if let Some(current_index) = self.player_order.iter().position(|p| p == current_player)
            {
                let next_index = (current_index + 1) % self.player_order.len();
                self.current_turn = Some(self.player_order[next_index].clone());
            }
        }
    }

    fn is_player_turn(&self, player: &str) -> bool {
        self.current_turn.as_ref() == Some(&player.to_string())
    }

    fn broadcast_to_all(&self, message: &str) {
        for player in self.players.values() {
            let _ = player.sender.send(message.to_string());
        }
    }

    fn get_ready_players(&self) -> Vec<String> {
        self.players
            .iter()
            .filter(|(_, player)| player.ready)
            .map(|(name, _)| name.clone())
            .collect()
    }

    fn send_game_state_to_player(&self, player_name: &str) {
        if let Some(player) = self.players.get(player_name) {
            let response = ServerAction::GameState {
                players: self.player_order.clone(),
                ready_players: self.get_ready_players(),
            };
            let _ = player
                .sender
                .send(serde_json::to_string(&response).unwrap());
        }
    }

    fn reset_game(&mut self) {
        self.game_started = false;
        self.current_turn = None;
        self.number = 0;

        // Set all players back to unready state
        for player in self.players.values_mut() {
            player.ready = false;
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "type")]
enum ClientAction {
    Join { player: String },
    Ready { player: String },
    UnReady { player: String },
    Guess { number: u32, player: String },
}

#[derive(Serialize)]
#[serde(tag = "type")]
enum ServerAction {
    PlayerJoined {
        player: String,
    },
    PlayerReady {
        player: String,
    },
    PlayerUnReady {
        player: String,
    },
    GameState {
        players: Vec<String>,
        ready_players: Vec<String>,
    },
    GameFull,
    GameStarted {
        current_turn: String,
    },
    TurnChanged {
        current_turn: String,
    },
    GuessResult {
        player: String,
        result: String,
    },
    Winner {
        player: String,
        number: u32,
    },
    GameReset,
    NotYourTurn {
        current_turn: String,
    },
    Error {
        message: String,
    },
}

async fn handle_client_action(
    action: ClientAction,
    game_state: &Arc<Mutex<GameState>>,
    sender: broadcast::Sender<String>,
) -> Option<String> {
    let mut state = game_state.lock().unwrap();

    match action {
        ClientAction::Join { player } => match state.add_player(player.clone(), sender.clone()) {
            Ok(()) => {
                let response = ServerAction::PlayerJoined {
                    player: player.clone(),
                };
                state.broadcast_to_all(&serde_json::to_string(&response).unwrap());

                // Send current game state to the newly joined player
                state.send_game_state_to_player(&player);
                None
            }
            Err(err) => {
                info!("Join error: {}", err);
                if err == "Game is full" {
                    Some(serde_json::to_string(&ServerAction::GameFull).unwrap())
                } else {
                    Some(serde_json::to_string(&ServerAction::Error { message: err }).unwrap())
                }
            }
        },
        ClientAction::Ready { player } => {
            if let Ok(()) = state.set_player_ready(&player, true) {
                let response = ServerAction::PlayerReady {
                    player: player.clone(),
                };
                state.broadcast_to_all(&serde_json::to_string(&response).unwrap());

                if state.all_players_ready() {
                    state.start_game();
                    let game_start_response = ServerAction::GameStarted {
                        current_turn: state.current_turn.clone().unwrap_or_default(),
                    };
                    state.broadcast_to_all(&serde_json::to_string(&game_start_response).unwrap());
                }
            }
            None
        }
        ClientAction::UnReady { player } => {
            if let Ok(()) = state.set_player_ready(&player, false) {
                let response = ServerAction::PlayerUnReady {
                    player: player.clone(),
                };
                state.broadcast_to_all(&serde_json::to_string(&response).unwrap());
            }
            None
        }
        ClientAction::Guess { number, player } => {
            if !state.game_started {
                return Some(
                    serde_json::to_string(&ServerAction::Error {
                        message: "Game not started".to_string(),
                    })
                    .unwrap(),
                );
            }

            if !state.is_player_turn(&player) {
                return Some(
                    serde_json::to_string(&ServerAction::NotYourTurn {
                        current_turn: state.current_turn.clone().unwrap_or_default(),
                    })
                    .unwrap(),
                );
            }

            let result = if number == state.number {
                let response = ServerAction::Winner {
                    player: player.clone(),
                    number: state.number,
                };
                state.broadcast_to_all(&serde_json::to_string(&response).unwrap());

                // Reset game after winner is declared
                state.reset_game();
                let reset_response = ServerAction::GameReset;
                state.broadcast_to_all(&serde_json::to_string(&reset_response).unwrap());

                "correct".to_string()
            } else if number < state.number {
                "too_low".to_string()
            } else {
                "too_high".to_string()
            };

            let guess_response = ServerAction::GuessResult {
                player: player.clone(),
                result: result.clone(),
            };
            state.broadcast_to_all(&serde_json::to_string(&guess_response).unwrap());

            // Only change turn if the guess was incorrect
            if result != "correct" {
                state.next_turn();
                let turn_response = ServerAction::TurnChanged {
                    current_turn: state.current_turn.clone().unwrap_or_default(),
                };
                state.broadcast_to_all(&serde_json::to_string(&turn_response).unwrap());
            }

            None
        }
    }
}

async fn websocket_handler(
    ws: WebSocketUpgrade,
    State(state): State<Arc<Mutex<GameState>>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| websocket(socket, state))
}

async fn websocket(socket: WebSocket, state: Arc<Mutex<GameState>>) {
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = broadcast::channel::<String>(100);

    // Spawn task to handle outgoing messages
    let tx_task = tokio::spawn(async move {
        while let Ok(msg) = rx.recv().await {
            if sender
                .send(axum::extract::ws::Message::Text(msg.into()))
                .await
                .is_err()
            {
                break;
            }
        }
    });

    // Handle incoming messages
    while let Some(msg) = receiver.next().await {
        if let Ok(msg) = msg {
            if let axum::extract::ws::Message::Text(text) = msg {
                if let Ok(action) = serde_json::from_str::<ClientAction>(&text) {
                    if let Some(response) = handle_client_action(action, &state, tx.clone()).await {
                        info!("Sending response: {}", response);
                        let _ = tx.send(response);
                    }
                }
            }
        }
    }

    tx_task.abort();
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_max_level(Level::DEBUG)
        .init();

    let state = Arc::new(Mutex::new(GameState::new()));

    let app = Router::new()
        .route("/ws", get(websocket_handler))
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], 3001));
    info!("Server running on {}", addr);

    let listener = TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
