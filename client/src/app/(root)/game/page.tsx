'use client'

import { useEffect, useState, useRef, useCallback, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type ServerMessage = {
  type: 'PlayerJoined' | 'PlayerReady' | 'PlayerUnReady' | 'GameState' | 'GameFull' | 'GameStarted' | 'TurnChanged' | 'GuessResult' | 'Winner' | 'GameReset' | 'NotYourTurn' | 'Error'
  player?: string
  current_turn?: string
  result?: string
  number?: number
  message?: string
  players?: string[]
  ready_players?: string[]
}

type GameState = 'waiting' | 'ready' | 'playing' | 'finished'

const GameComponent = () => {
  const searchParams = useSearchParams()
  const router = useRouter()
  const username = searchParams.get('username')
  const wsRef = useRef<WebSocket | null>(null)
  const currentGuessRef = useRef<string>('')
  
  const [gameState, setGameState] = useState<GameState>('waiting')
  const [players, setPlayers] = useState<string[]>([])
  const [readyPlayers, setReadyPlayers] = useState<string[]>([])
  const [currentTurn, setCurrentTurn] = useState<string>('')
  const [isReady, setIsReady] = useState(false)
  const [guess, setGuess] = useState('')
  const [guessHistory, setGuessHistory] = useState<Array<{player: string, guess: number, result: string}>>([])
  const [winner, setWinner] = useState<string>('')
  const [winningNumber, setWinningNumber] = useState<number>(0)
  const [error, setError] = useState<string>('')
  const [isConnected, setIsConnected] = useState(false)
  const [isConnecting, setIsConnecting] = useState(false)
  const [connectionAttempts, setConnectionAttempts] = useState(0)
  const maxRetries = 3

  // Update ref when guess changes
  useEffect(() => {
    currentGuessRef.current = guess
  }, [guess])

  const handleWebSocketMessage = useCallback((event: MessageEvent) => {
    const message: ServerMessage = JSON.parse(event.data)
    console.log('Received message:', message)
    
    switch (message.type) {
      case 'PlayerJoined':
        if (message.player) {
          console.log('Player joined:', message.player)
          setPlayers(prev => {
            const newPlayers = prev.includes(message.player!) ? prev : [...prev, message.player!]
            console.log('Updated players list:', newPlayers)
            return newPlayers
          })
        }
        break
        
      case 'PlayerReady':
        if (message.player) {
          setReadyPlayers(prev => {
            if (!prev.includes(message.player!)) {
              return [...prev, message.player!]
            }
            return prev
          })
        }
        break
        
      case 'PlayerUnReady':
        if (message.player) {
          setReadyPlayers(prev => prev.filter(p => p !== message.player))
        }
        break
        
      case 'GameState':
        // Sync the complete game state
        if (message.players) {
          setPlayers(message.players)
        }
        if (message.ready_players) {
          setReadyPlayers(message.ready_players)
        }
        break
        
      case 'GameFull':
        setError('Game is full! Please try again later.')
        break
        
      case 'GameStarted':
        setGameState('playing')
        setCurrentTurn(message.current_turn || '')
        setGuessHistory([])
        setWinner('')
        setError('')
        break
        
      case 'TurnChanged':
        setCurrentTurn(message.current_turn || '')
        break
        
      case 'GuessResult':
        if (message.player && message.result) {
          if (message.player === username) {
            // For our own guess, we know the number
            const currentGuess = parseInt(currentGuessRef.current)
            if (!isNaN(currentGuess)) {
              setGuessHistory(prev => [...prev, {
                player: message.player!,
                guess: currentGuess,
                result: message.result!
              }])
            }
          } else {
            // For other player's guess, we don't know their guess number
            setGuessHistory(prev => [...prev, {
              player: message.player!,
              guess: 0, // We don't know their guess
              result: message.result!
            }])
          }
        }
        setGuess('')
        break
        
      case 'Winner':
        setGameState('finished')
        setWinner(message.player || '')
        setWinningNumber(message.number || 0)
        break
        
      case 'GameReset':
        setGameState('ready')
        setIsReady(false)
        setReadyPlayers([])
        setGuessHistory([])
        setWinner('')
        setCurrentTurn('')
        break
        
      case 'NotYourTurn':
        setError('It\'s not your turn!')
        setTimeout(() => setError(''), 3000)
        break
        
      case 'Error':
        setError(message.message || 'An error occurred')
        setTimeout(() => setError(''), 3000)
        break
    }
  }, [username])

  const connectWebSocket = useCallback((retryCount = 0) => {
    if (retryCount >= maxRetries) {
      setError('Unable to connect to game server. Please make sure the server is running on localhost:3001')
      setIsConnecting(false)
      return
    }

    setIsConnecting(true)
    setConnectionAttempts(retryCount)
    
    // Connect to WebSocket
    const ws = new WebSocket('ws://localhost:3001/ws')
    wsRef.current = ws

    ws.onopen = () => {
      console.log('Connected to server')
      setIsConnected(true)
      setIsConnecting(false)
      setConnectionAttempts(0)
      setError('')
      
      // Reset game state when connecting
      setPlayers([])
      setReadyPlayers([])
      setGameState('waiting')
      setGuessHistory([])
      setWinner('')
      setCurrentTurn('')
      
      // Join the game
      ws.send(JSON.stringify({
        type: 'Join',
        player: username
      }))
    }

    ws.onmessage = handleWebSocketMessage

    ws.onclose = (event) => {
      console.log('Disconnected from server', event.code, event.reason)
      setIsConnected(false)
      setIsConnecting(false)
      
      // Only retry if it wasn't a clean close and we haven't exceeded retries
      if (event.code !== 1000 && retryCount < maxRetries) {
        setTimeout(() => {
          console.log(`Retrying connection... (${retryCount + 1}/${maxRetries})`)
          connectWebSocket(retryCount + 1)
        }, 2000 * (retryCount + 1)) // Exponential backoff
      } else if (event.code !== 1000) {
        setError('Connection lost. Please refresh the page to reconnect.')
      }
    }

    ws.onerror = (error) => {
      console.error('WebSocket error:', error)
      setIsConnected(false)
      setIsConnecting(false)
      
      if (retryCount === 0) {
        // First attempt failed - likely server is not running
        setError('Cannot connect to game server. Please make sure the Rust server is running on localhost:3001')
      }
    }
  }, [username, handleWebSocketMessage, maxRetries])

  useEffect(() => {
    if (!username) {
      router.push('/')
      return
    }

    connectWebSocket()

    return () => {
      if (wsRef.current) {
        wsRef.current.close(1000, 'Component unmounting')
      }
    }
  }, [username, router, connectWebSocket])

  const handleReady = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      const action = isReady ? 'UnReady' : 'Ready'
      wsRef.current.send(JSON.stringify({
        type: action,
        player: username
      }))
      setIsReady(!isReady)
      
      if (!isReady && readyPlayers.length + 1 === 2) {
        setGameState('ready')
      }
    }
  }

  const handleGuess = () => {
    const guessNumber = parseInt(guess)
    if (isNaN(guessNumber) || guessNumber < 1 || guessNumber > 100) {
      setError('Please enter a number between 1 and 100')
      setTimeout(() => setError(''), 3000)
      return
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'Guess',
        number: guessNumber,
        player: username
      }))
    }
  }

  const handlePlayAgain = () => {
    handleReady()
  }

  const handleRetryConnection = () => {
    if (!isConnecting) {
      setError('')
      connectWebSocket()
    }
  }

  const getResultColor = (result: string) => {
    switch (result) {
      case 'too_high': return 'text-red-400'
      case 'too_low': return 'text-blue-400'
      case 'correct': return 'text-green-400'
      default: return 'text-gray-400'
    }
  }

  const getResultText = (result: string) => {
    switch (result) {
      case 'too_high': return 'Too High!'
      case 'too_low': return 'Too Low!'
      case 'correct': return 'Correct!'
      default: return result
    }
  }

  if (!username) {
    return null
  }

  return (
    <div className='py-4 px-3 h-full'>
      <div className='mb-6'>
        <h1 className='font-bold text-3xl text-center text-white mb-2'>
          Number Guessing Game
        </h1>
        <p className='text-center text-white/70'>
          Playing as: <span className='font-semibold text-white'>{username}</span>
        </p>
        <div className='flex justify-center items-center gap-2 mt-2'>
          <div className={`w-3 h-3 rounded-full ${
            isConnecting ? 'bg-yellow-500 animate-pulse' : 
            isConnected ? 'bg-green-500' : 'bg-red-500'
          }`} />
          <span className='text-white/70 text-sm'>
            {isConnecting ? `Connecting${connectionAttempts > 0 ? ` (${connectionAttempts}/${maxRetries})` : ''}...` : 
             isConnected ? 'Connected' : 'Disconnected'}
          </span>
        </div>
      </div>

      {error && (
        <div className='bg-red-500/20 border border-red-500 text-red-300 p-3 rounded-md mb-4 text-center'>
          <p className='mb-2'>{error}</p>
          {!isConnected && !isConnecting && (
            <Button
              onClick={handleRetryConnection}
              size='sm'
              className='bg-red-500 hover:bg-red-400 text-white font-semibold'
            >
              Retry Connection
            </Button>
          )}
        </div>
      )}

      <div className='grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-6xl mx-auto'>
        {/* Game Area */}
        <div className='bg-gray-800/50 backdrop-blur-sm rounded-lg p-6 border border-gray-700'>
          <h2 className='text-xl font-bold text-white mb-4'>Game Status</h2>
          
          {!isConnected && !isConnecting && (
            <div className='text-center mb-4'>
              <div className='bg-yellow-500/20 border border-yellow-500 text-yellow-300 p-4 rounded-md'>
                <h3 className='font-bold mb-2'>⚠️ Server Not Connected</h3>
                <p className='text-sm mb-3'>
                  Make sure the Rust server is running:
                </p>
                <div className='bg-gray-800 p-2 rounded text-sm font-mono text-left'>
                  <p>cd ../server</p>
                  <p>cargo run</p>
                </div>
              </div>
            </div>
          )}
          
          {isConnecting && (
            <div className='text-center mb-4'>
              <div className='bg-blue-500/20 border border-blue-500 text-blue-300 p-4 rounded-md'>
                <h3 className='font-bold mb-2'>🔄 Connecting to Server...</h3>
                <p className='text-sm'>
                  Attempt {connectionAttempts + 1} of {maxRetries}
                </p>
              </div>
            </div>
          )}
          
          {/* Players List */}
          <div className='mb-4'>
            <h3 className='text-white font-semibold mb-2'>Players ({players.length}/2)</h3>
            <div className='space-y-2'>
              {players.length === 0 && isConnected && (
                <p className='text-white/70 text-sm italic'>Waiting for players to join...</p>
              )}
              {players.map(player => (
                <div key={player} className='flex items-center justify-between bg-gray-700/50 p-2 rounded'>
                  <span className='text-white'>{player}</span>
                  <div className='flex items-center gap-2'>
                    {readyPlayers.includes(player) && (
                      <span className='text-green-400 text-sm'>Ready</span>
                    )}
                    {currentTurn === player && gameState === 'playing' && (
                      <span className='text-yellow-400 text-sm font-semibold'>Your Turn</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Game State Actions */}
          {isConnected && gameState === 'waiting' && players.length < 2 && (
            <div className='text-center'>
              <p className='text-white/70 mb-4'>Waiting for another player to join...</p>
            </div>
          )}

          {isConnected && gameState === 'waiting' && players.length === 2 && (
            <div className='text-center'>
              <p className='text-white/70 mb-4'>All players joined! Get ready to start.</p>
              <Button
                onClick={handleReady}
                className={`w-full ${isReady 
                  ? 'bg-red-500 hover:bg-red-400' 
                  : 'bg-green-500 hover:bg-green-400'
                } transition-colors font-bold`}
              >
                {isReady ? 'Cancel Ready' : 'Ready to Play'}
              </Button>
            </div>
          )}

          {isConnected && gameState === 'playing' && (
            <div className='space-y-4'>
              <div className='text-center'>
                <p className='text-white mb-2'>
                  Current Turn: <span className='font-bold text-yellow-400'>{currentTurn}</span>
                </p>
                <p className='text-white/70 text-sm'>Guess a number between 1 and 100!</p>
              </div>

              {currentTurn === username && (
                <div className='space-y-3'>
                  <Input
                    type='number'
                    min='1'
                    max='100'
                    value={guess}
                    onChange={(e) => setGuess(e.target.value)}
                    placeholder='Enter your guess (1-100)'
                    className='text-white bg-gray-700 border-gray-600 focus:border-indigo-500 focus:ring-indigo-500 placeholder-gray-400'
                    onKeyPress={(e) => {
                      if (e.key === 'Enter') {
                        handleGuess()
                      }
                    }}
                  />
                  <Button
                    onClick={handleGuess}
                    className='w-full bg-indigo-500 hover:bg-indigo-400 transition-colors font-bold'
                    disabled={!guess}
                  >
                    Submit Guess
                  </Button>
                </div>
              )}

              {currentTurn !== username && (
                <div className='text-center'>
                  <p className='text-white/70'>Waiting for {currentTurn} to make their guess...</p>
                </div>
              )}
            </div>
          )}

          {isConnected && gameState === 'finished' && (
            <div className='text-center space-y-4'>
              <div className='bg-green-500/20 border border-green-500 text-green-300 p-4 rounded-md'>
                <h3 className='text-xl font-bold mb-2'>🎉 Game Over! 🎉</h3>
                <p className='text-lg'>
                  <span className='font-bold'>{winner}</span> wins!
                </p>
                <p className='text-sm mt-1'>
                  The number was <span className='font-bold'>{winningNumber}</span>
                </p>
              </div>
              <Button
                onClick={handlePlayAgain}
                className='w-full bg-green-500 hover:bg-green-400 transition-colors font-bold'
              >
                Play Again
              </Button>
            </div>
          )}
        </div>

        {/* Guess History */}
        <div className='bg-gray-800/50 backdrop-blur-sm rounded-lg p-6 border border-gray-700'>
          <h2 className='text-xl font-bold text-white mb-4'>Guess History</h2>
          
          {guessHistory.length === 0 ? (
            <p className='text-white/70 text-center'>No guesses yet</p>
          ) : (
            <div className='space-y-2 max-h-96 overflow-y-auto'>
              {guessHistory.map((entry, index) => (
                <div key={index} className='bg-gray-700/50 p-3 rounded flex items-center justify-between'>
                  <div>
                    <span className='text-white font-semibold'>{entry.player}</span>
                    {entry.guess > 0 && (
                      <span className='text-white/70 ml-2'>guessed {entry.guess}</span>
                    )}
                    {entry.guess === 0 && entry.player !== username && (
                      <span className='text-white/70 ml-2'>made a guess</span>
                    )}
                  </div>
                  <span className={`font-semibold ${getResultColor(entry.result)}`}>
                    {getResultText(entry.result)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Instructions */}
      <div className='mt-6 bg-gray-800/30 backdrop-blur-sm rounded-lg p-4 border border-gray-700 max-w-4xl mx-auto'>
        <h3 className='text-white font-bold mb-2'>How to Play:</h3>
        <ul className='text-white/70 text-sm space-y-1'>
          <li>• Wait for 2 players to join the game</li>
          <li>• Both players must click &quot;Ready to Play&quot; to start</li>
          <li>• Take turns guessing a number between 1 and 100</li>
          <li>• The server will tell you if your guess is too high, too low, or correct</li>
          <li>• The first player to guess correctly wins!</li>
          <li>• After someone wins, you can play again</li>
        </ul>
      </div>
    </div>
  )
}

const LoadingFallback = () => (
  <div className='py-4 px-3 h-full flex items-center justify-center'>
    <div className='text-white text-center'>
      <div className='animate-spin rounded-full h-8 w-8 border-2 border-gray-300 border-t-indigo-500 mx-auto mb-4'></div>
      <p>Loading game...</p>
    </div>
  </div>
)

const Page = () => {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <GameComponent />
    </Suspense>
  )
}

export default Page
