export default function FeedbackPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 pt-16 gap-6 text-center">
      <div className="text-6xl" aria-hidden="true">🔒</div>
      <p className="text-fg text-heading-2">Answer locked in!</p>
      <div className="flex justify-center mt-2">
        <div role="status" aria-label="Waiting for results" className="w-8 h-8 border-4 border-link border-t-transparent rounded-full animate-spin" />
      </div>
      <p className="text-fg-muted text-sm">Waiting for host to reveal results…</p>
    </div>
  );
}
