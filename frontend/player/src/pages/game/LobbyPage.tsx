import { useGame } from './GameLayout';

export default function LobbyPage() {
  const { roomCode, playerCount, gameStatus } = useGame();

  const statusText = gameStatus === 'IN_PROGRESS'
    ? 'Waiting for next question…'
    : 'Waiting for host to start…';

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 pt-16 gap-6 text-center">
      <div className="space-y-2">
        <p className="text-eyebrow text-fg-muted uppercase tracking-widest">Room</p>
        <p className="text-4xl font-black font-mono tracking-widest text-fg">{roomCode}</p>
      </div>

      <div className="mt-4 space-y-2">
        <div className="flex justify-center">
          <div role="status" aria-label="Waiting" className="w-12 h-12 border-4 border-link border-t-transparent rounded-full animate-spin" />
        </div>
        <p className="text-fg-secondary text-lg font-medium">{statusText}</p>
        <p className="text-fg-muted text-sm">
          {playerCount} player{playerCount !== 1 ? 's' : ''} in room
        </p>
      </div>
    </div>
  );
}
