import { useNavigate } from 'react-router-dom';
import { useGame } from './GameLayout';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { cn } from '../../lib/utils';
import type { AnswerReveal, HostQuestionSummaryItem, OptionItem } from '../../types/game';

// Renders one option's content: its text, its thumbnail, or (a question saved before T8 and
// never re-edited) a plain string.
function OptionDisplay({ opt }: { opt: OptionItem }) {
  if (typeof opt === 'string') return <>{opt}</>;
  if (opt.type === 'image') {
    return <img src={`data:${opt.contentType};base64,${opt.data}`} alt="" className="h-6 w-6 rounded-sm object-cover inline-block align-middle" />;
  }
  return <>{opt.value}</>;
}

const TARGET_BUCKETS = 8;

interface Bucket {
  label: string;
  count: number;
  rangeStart: number;
  rangeEnd: number;
}

export function chooseWidth(ceiling: number): number {
  const N = ceiling + 1;
  let bestW = 1;
  let bestDiff = Infinity;
  for (let w = 1; w * w <= N; w++) {
    if (N % w !== 0) continue;
    for (const cand of [w, N / w]) {
      const numBins = N / cand;
      if (numBins < 2) continue;
      const diff = Math.abs(numBins - TARGET_BUCKETS);
      if (diff < bestDiff) { bestDiff = diff; bestW = cand; }
    }
  }
  if (bestDiff > TARGET_BUCKETS) bestW = Math.max(1, Math.ceil(N / TARGET_BUCKETS));
  return bestW;
}

export function buildBuckets(scores: number[], maxPossibleScore: number): Bucket[] {
  const ceiling = Math.max(maxPossibleScore, 1);
  const width = chooseWidth(ceiling);
  const numBuckets = Math.ceil((ceiling + 1) / width);
  const buckets: Bucket[] = Array.from({ length: numBuckets }, (_, i) => {
    const start = i * width;
    const end = Math.min(start + width - 1, ceiling);
    const label = start === end ? `${start}` : `${start}–${end}`;
    return { label, count: 0, rangeStart: start, rangeEnd: end };
  });
  for (const score of scores) {
    const idx = Math.min(Math.floor(score / width), numBuckets - 1);
    buckets[idx].count++;
  }
  return buckets;
}

// ---------------------------------------------------------------------------
// Per-question summary card
// ---------------------------------------------------------------------------

function optionLabel(i: number) { return String.fromCharCode(65 + i); }

// `label` is omitted where a header line above the bar already names the row (T9 R17).
function AnswerBar({ label, count, total, correct, colorClass }: {
  label?: string; count: number; total: number; correct: boolean; colorClass: string;
}) {
  const pct = total > 0 ? (count / total) * 100 : 0;
  return (
    <div className="flex items-center gap-3 text-xl">
      {label && (
        <span className={cn('w-8 text-center font-bold shrink-0', correct ? 'text-success-fg' : 'text-fg-muted')}>
          {label}
        </span>
      )}
      <div className="flex-1 h-6 bg-surface-sunken rounded overflow-hidden">
        <div
          className={cn('h-full rounded transition-all duration-500', colorClass)}
          style={{ width: `${Math.max(pct, count > 0 ? 2 : 0)}%` }}
        />
      </div>
      <span className={cn('w-12 text-right text-xl font-semibold shrink-0', correct ? 'text-success-fg' : 'text-fg')}>
        {count}
      </span>
      {correct && <span className="text-success-fg font-bold shrink-0 w-5">✓</span>}
      {!correct && <span className="w-5 shrink-0" />}
    </div>
  );
}

function QuestionCard({ item, index }: { item: HostQuestionSummaryItem; index: number }) {
  const { type, gradingType, prompt, config, answerReveal, answerDistribution, totalAnswered, totalPlayers, correctCount, avgAnswerTimeMs, pointsValue } = item;

  const typeLabel: Record<string, string> = {
    multiple_choice: 'Multiple Choice',
    true_false: 'True / False',
    fill_in_the_blank: 'Fill in the Blank',
    multi_select: 'Multi-Select',
    click_region: 'Click the Region',
    numeric_estimate: 'Numeric Estimate',
  };

  const answeredPct = totalPlayers > 0 ? Math.round((totalAnswered / totalPlayers) * 100) : 0;
  const correctPct = totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0;

  const reveal = answerReveal as AnswerReveal;

  function isCorrectIndex(i: number): boolean {
    if (reveal.type === 'multiple_choice') {
      return (reveal as { type: 'multiple_choice'; correctIndices: number[] }).correctIndices.includes(i);
    }
    if (reveal.type === 'multi_select') {
      return ((reveal as { type: 'multi_select'; answerPoints: number[] }).answerPoints[i] ?? 0) > 0;
    }
    return false;
  }
  function isCorrectTF(val: 'true' | 'false'): boolean {
    if (reveal.type !== 'true_false') return false;
    const rv = reveal as { type: 'true_false'; correctValue: boolean };
    return val === 'true' ? rv.correctValue : !rv.correctValue;
  }

  return (
    <div className="w-full bg-surface border border-border rounded-xl p-5 space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-2 flex-wrap text-xl">
          <span className="text-fg-muted uppercase tracking-widest font-semibold">
            Q{index + 1}
          </span>
          <span className="text-fg-muted">·</span>
          <span className="text-fg-muted uppercase tracking-widest">
            {typeLabel[type] ?? type}
          </span>
          <span className="text-fg-muted">·</span>
          <Badge size="lg" tone={gradingType === 'COMPLETENESS' ? 'warning' : 'primary'}>
            {gradingType === 'COMPLETENESS' ? 'Participation' : 'Accuracy'}
          </Badge>
          <span className="text-fg-muted">·</span>
          <span className="text-fg-muted">{pointsValue} {pointsValue === 1 ? 'pt' : 'pts'}</span>
        </div>
        <div className="text-right text-xl text-fg-muted shrink-0">
          <span className="text-fg-secondary font-semibold">{totalAnswered}</span>/{totalPlayers} answered
          {avgAnswerTimeMs !== null && (
            <span className="ml-2 text-fg-muted">· avg {(avgAnswerTimeMs / 1000).toFixed(1)}s</span>
          )}
        </div>
      </div>

      {/* Prompt */}
      <p className="text-heading-3 text-fg">{prompt}</p>

      {/* Distribution */}
      <div className="space-y-2">
        {(type === 'multiple_choice' || type === 'multi_select') && (config.options ?? []).map((opt, i) => {
          const count = answerDistribution[String(i)] ?? 0;
          const correct = isCorrectIndex(i);
          return (
            <div key={i} className="space-y-0.5">
              <div className="flex items-center gap-2 text-xl text-fg-muted">
                <span className={cn('font-bold', correct && 'text-success-fg')}>{optionLabel(i)}.</span>
                <span className={correct ? 'text-success-fg' : ''}><OptionDisplay opt={opt} /></span>
              </div>
              <AnswerBar
                count={count}
                total={totalPlayers}
                correct={correct}
                colorClass={correct ? 'bg-success-solid' : 'bg-border-strong'}
              />
            </div>
          );
        })}

        {type === 'true_false' && (['true', 'false'] as const).map((val) => {
          const count = answerDistribution[val] ?? 0;
          const correct = isCorrectTF(val);
          return (
            <AnswerBar
              key={val}
              label={val === 'true' ? 'T' : 'F'}
              count={count}
              total={totalPlayers}
              correct={correct}
              colorClass={correct ? 'bg-success-solid' : 'bg-border-strong'}
            />
          );
        })}

        {type === 'fill_in_the_blank' && (
          <div className="space-y-2">
            {reveal.type === 'fill_in_the_blank' && (
              <p className="text-fg-muted text-xl">
                Accepted:{' '}
                {(reveal as { type: 'fill_in_the_blank'; acceptedAnswers: string[]; editDistance: number }).acceptedAnswers.map((a, i, arr) => (
                  <span key={i}>
                    <span className="text-success-fg font-mono">"{a}"</span>
                    {i < arr.length - 1 && <span className="text-fg-muted">, </span>}
                  </span>
                ))}
                {(reveal as { type: 'fill_in_the_blank'; acceptedAnswers: string[]; editDistance: number }).editDistance > 0 && (
                  <span className="text-fg-muted ml-1">
                    (±{(reveal as { type: 'fill_in_the_blank'; acceptedAnswers: string[]; editDistance: number }).editDistance} typo)
                  </span>
                )}
              </p>
            )}
          </div>
        )}

        {type === 'numeric_estimate' && (() => {
          let sum = 0;
          let count = 0;
          for (const [k, c] of Object.entries(answerDistribution)) {
            sum += Number(k) * c;
            count += c;
          }
          // Under COMPLETENESS, reveal.type is 'completeness' (no target value) — still show
          // the average guess, just without a "Correct:" line to compare it against.
          return (
            <p className="text-fg-muted text-xl">
              {reveal.type === 'numeric_estimate' && (
                <>Correct: <span className="text-success-fg font-semibold">{reveal.correctValue}</span></>
              )}
              {count > 0 && (
                <span className="ml-2 text-fg-muted">
                  · average guess: {(sum / count).toFixed(1)}
                </span>
              )}
            </p>
          );
        })()}

        {type === 'click_region' && gradingType === 'ACCURACY' && (() => {
          const tierCounts: Record<'full' | 'partial' | 'miss', number> = {
            full: 0,
            partial: 0,
            miss: 0,
          };
          for (const [key, c] of Object.entries(answerDistribution)) {
            const tier = (key.split(':')[1] ?? 'miss') as 'full' | 'partial' | 'miss';
            tierCounts[tier] = (tierCounts[tier] ?? 0) + c;
          }
          const rows: { key: 'full' | 'partial' | 'miss'; label: string; colorClass: string }[] = [
            // Same tier → fill mapping as the Results heatmap (TIER_FILL in ResultsPage.tsx).
            { key: 'full', label: 'Full credit', colorClass: 'bg-success-solid' },
            { key: 'partial', label: 'Partial credit', colorClass: 'bg-warning-solid' },
            { key: 'miss', label: 'Miss', colorClass: 'bg-danger-solid' },
          ];
          return (
            <div className="space-y-2">
              {rows.map(({ key, label, colorClass }) => (
                <div key={key} className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xl text-fg-muted">
                    <span className={key === 'full' ? 'text-success-fg' : ''}>{label}</span>
                  </div>
                  <AnswerBar
                    count={tierCounts[key]}
                    total={totalPlayers}
                    correct={key === 'full'}
                    colorClass={colorClass}
                  />
                </div>
              ))}
            </div>
          );
        })()}
        {/* COMPLETENESS: no target to score against, so the full/partial/miss breakdown above
            doesn't apply — just report how many taps came in. */}
        {type === 'click_region' && gradingType === 'COMPLETENESS' && (
          <p className="text-fg-muted text-xl">{totalAnswered} taps recorded</p>
        )}
      </div>

      {/* Footer stats */}
      <div className="flex items-center gap-4 pt-1 border-t border-border text-xl">
        {gradingType === 'ACCURACY' ? (
          <>
            <span className="text-success-fg font-semibold">{correctCount} correct</span>
            <span className="text-fg-muted">·</span>
            <span className="text-fg-muted">{correctPct}% accuracy</span>
            <span className="text-fg-muted">·</span>
            <span className="text-fg-muted">{answeredPct}% responded</span>
          </>
        ) : (
          <>
            <span className="text-warning-fg font-semibold">{totalAnswered} completed</span>
            <span className="text-fg-muted">·</span>
            <span className="text-fg-muted">{answeredPct}% response rate</span>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function GameOverPage() {
  const { gameOver } = useGame();
  const navigate = useNavigate();

  if (!gameOver) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-xl text-fg-muted">Loading final results…</p>
      </div>
    );
  }

  const { scores, playerCount, maxPossibleScore, questionSummary = [] } = gameOver;
  const buckets = buildBuckets(scores, maxPossibleScore);
  const maxCount = Math.max(...buckets.map(b => b.count), 1);

  const avg = scores.length > 0
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : 0;
  const high = scores.length > 0 ? Math.max(...scores) : 0;

  return (
    <div className="min-h-screen flex flex-col items-center p-8 gap-8">
      <div className="text-center">
        <h1 className="text-display-2 text-fg">Game Over!</h1>
        <p className="text-xl text-fg-muted mt-2">{playerCount} players · Max possible: {maxPossibleScore.toLocaleString()} pts</p>
      </div>

      {/* Histogram */}
      <div className="w-full max-w-3xl">
        <p className="text-xl text-fg-muted uppercase tracking-widest text-center mb-4">Score Distribution</p>
        <div className="flex items-end gap-2 h-48">
          {buckets.map((bucket, i) => {
            const heightPct = (bucket.count / maxCount) * 100;
            return (
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <span className="text-fg-secondary text-xl font-semibold">
                  {bucket.count > 0 ? bucket.count : ''}
                </span>
                <div className="w-full bg-surface-sunken rounded-t-lg relative" style={{ height: '160px' }}>
                  <div
                    className="absolute bottom-0 left-0 right-0 bg-primary rounded-t-lg transition-all duration-700"
                    style={{ height: `${Math.max(heightPct, bucket.count > 0 ? 4 : 0)}%` }}
                  />
                </div>
                <span className="text-fg-muted text-xl">{bucket.label}</span>
              </div>
            );
          })}
        </div>
        <p className="text-fg-muted text-xl text-center mt-1">Score (points) →</p>
      </div>

      {/* Summary stats */}
      <div className="flex gap-12 text-center">
        <div>
          <p className="text-fg-muted text-xl uppercase tracking-widest">Average</p>
          <p className="text-fg text-heading-3">{avg.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-fg-muted text-xl uppercase tracking-widest">High Score</p>
          <p className="text-fg text-heading-3">{high.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-fg-muted text-xl uppercase tracking-widest">Players</p>
          <p className="text-fg text-heading-3">{playerCount}</p>
        </div>
      </div>

      <Button size="xl" onClick={() => navigate('/home')}>New Game</Button>

      {/* Per-question breakdown */}
      {questionSummary.length > 0 && (
        <div className="w-full max-w-3xl space-y-4 pb-8">
          <p className="text-xl text-fg-muted uppercase tracking-widest text-center">
            Question Breakdown
          </p>
          {questionSummary.map((item, i) => (
            <QuestionCard key={item.questionId} item={item} index={i} />
          ))}
        </div>
      )}
    </div>
  );
}
