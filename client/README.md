# Number Guessing Game - Frontend

This is the frontend for a multiplayer number guessing game built with Next.js, TypeScript, and Tailwind CSS.

## Features

- **Real-time multiplayer gameplay** using WebSockets
- **Turn-based guessing** system
- **Live game state updates** for all players
- **Responsive design** that works on desktop and mobile
- **Game history tracking** to see previous guesses
- **Ready/Unready system** for game coordination
- **Error handling** for network issues and game states

## Game Flow

1. **Join Game**: Enter your username on the home page
2. **Wait for Players**: Game requires exactly 2 players
3. **Get Ready**: Both players must click "Ready to Play"
4. **Take Turns**: Players alternate guessing numbers between 1-100
5. **Get Feedback**: Server responds with "too high", "too low", or "correct"
6. **Win Condition**: First player to guess correctly wins
7. **Play Again**: Option to reset and play another round

## Getting Started

### Prerequisites

- Node.js 18+ 
- npm or yarn
- The Rust backend server running on `localhost:3001`

### Installation

1. Install dependencies:
```bash
npm install
# or
yarn install
```

2. Start the development server:
```bash
npm run dev
# or
yarn dev
```

3. Open [http://localhost:3000](http://localhost:3000) in your browser

### Backend Requirement

This frontend connects to a WebSocket server that should be running on `ws://localhost:3001/ws`. Make sure to start the Rust backend server first:

```bash
cd ../server
cargo run
```

## Project Structure

```
src/
├── app/
│   ├── (root)/
│   │   ├── layout.tsx          # Root layout wrapper
│   │   ├── page.tsx            # Home page with username input
│   │   └── game/
│   │       └── page.tsx        # Main game interface
│   ├── layout.tsx              # App layout with global styles
│   └── globals.css             # Global CSS and Tailwind config
├── components/
│   ├── ui/                     # Shadcn/ui components
│   │   ├── button.tsx
│   │   ├── input.tsx
│   │   └── ...
│   └── LoadingSpinner.tsx      # Loading spinner component
└── lib/
    └── utils.ts                # Utility functions
```

## Key Features

### WebSocket Communication

The game uses WebSocket for real-time communication with the server. Messages include:

- **Client → Server**: Join, Ready, UnReady, Guess
- **Server → Client**: PlayerJoined, GameStarted, TurnChanged, GuessResult, Winner, etc.

### Game States

- **Waiting**: Waiting for players to join
- **Ready**: All players joined, waiting for ready confirmation
- **Playing**: Game in progress with turn-based guessing
- **Finished**: Game over, showing winner

### UI Components

- **Connection Status**: Shows real-time connection state
- **Player List**: Displays all players and their ready status
- **Game Controls**: Context-sensitive buttons and inputs
- **Guess History**: Live tracking of all guesses and results
- **Error Handling**: User-friendly error messages

## Technologies Used

- **Next.js 15** - React framework with app router
- **TypeScript** - Type safety and better developer experience
- **Tailwind CSS** - Utility-first CSS framework
- **Shadcn/ui** - High-quality UI components
- **WebSocket API** - Real-time bidirectional communication

## Development

### Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run lint` - Run ESLint
- `npm run type-check` - Run TypeScript compiler

### Code Style

The project uses ESLint and TypeScript for code quality. The codebase follows:

- Functional components with React hooks
- TypeScript for type safety
- Tailwind CSS for styling
- Component composition patterns

## Contributing

1. Follow the existing code style and patterns
2. Add TypeScript types for new features
3. Test WebSocket connections with the backend
4. Ensure responsive design on different screen sizes

## License

This project is part of a learning exercise and is available for educational purposes.
