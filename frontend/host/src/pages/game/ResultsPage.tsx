import { useEffect, useState } from 'react';
import { useGame } from './GameLayout';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { buildBuckets } from './GameOverPage';
import type { AnswerReveal, ImageValue, OptionItem } from '../../types/game';

const RESULTS_DISPLAY_SECONDS = 10;

function optionLabel(i: number): string {
  return String.fromCharCode(65 + i);
}

function toDataUri(image: ImageValue): string {
  return `data:${image.contentType};base64,${image.data}`;
}

// Renders one option's content for a bar's label: its text, its thumbnail, or (a question saved
// before T8 and never re-edited) a plain string.
function OptionBarContent({ opt }: { opt: OptionItem }) {
  if (typeof opt === 'string') return <>{opt}</>;
  if (opt.type === 'image') {
    return <img src={toDataUri(opt)} alt="" className="h-8 w-8 rounded-sm object-cover inline-block align-middle" />;
  }
  return <>{opt.value}</>;
}

// ---------------------------------------------------------------------------
// Levenshtein distance — used to colour word-cloud entries for FITB questions
// ---------------------------------------------------------------------------

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

// ---------------------------------------------------------------------------
// Word Cloud — for fill_in_the_blank questions
// ---------------------------------------------------------------------------

interface WordCloudProps {
  distribution: Record<string, number>;
  answerReveal: AnswerReveal;
  totalAnswered: number;
  totalPlayers: number;
}

function WordCloud({ distribution, answerReveal, totalAnswered, totalPlayers }: WordCloudProps) {
  const entries = Object.entries(distribution).sort(([, a], [, b]) => b - a);
  const maxCount = Math.max(...entries.map(([, c]) => c), 1);

  const isAccuracy =
    'type' in answerReveal && answerReveal.type === 'fill_in_the_blank';
  const acceptedAnswers: string[] =
    isAccuracy && 'acceptedAnswers' in answerReveal
      ? (answerReveal as { type: 'fill_in_the_blank'; acceptedAnswers: string[]; editDistance: number }).acceptedAnswers.map(a => a.toLowerCase())
      : [];
  const editDistance: number =
    isAccuracy && 'editDistance' in answerReveal
      ? (answerReveal as { type: 'fill_in_the_blank'; acceptedAnswers: string[]; editDistance: number }).editDistance
      : 0;

  // Stage rule: the smallest step must stay text-xl (20px). If this ever becomes a computed
  // numeric size, clamp it with Math.max(20, computedPx).
  function sizeClass(count: number): string {
    const f = count / maxCount;
    if (f > 0.75) return 'text-5xl font-black';
    if (f > 0.5)  return 'text-4xl font-bold';
    if (f > 0.25) return 'text-3xl font-semibold';
    if (f > 0.1)  return 'text-2xl font-medium';
    return 'text-xl';
  }

  function isCorrectWord(word: string): boolean {
    if (!isAccuracy || acceptedAnswers.length === 0) return false;
    return acceptedAnswers.some(a => levenshtein(word.toLowerCase(), a) <= editDistance);
  }

  return (
    <div className="w-full max-w-3xl flex flex-col gap-4">
      {isAccuracy && acceptedAnswers.length > 0 && (
        <p className="text-center text-fg-muted text-xl">
          Correct answer:{' '}
          <span className="text-success-fg font-semibold">
            {(answerReveal as { acceptedAnswers: string[] }).acceptedAnswers.join(' / ')}
            {editDistance > 0 && (
              <span className="text-fg-muted font-normal text-xl ml-1">(±{editDistance})</span>
            )}
          </span>
        </p>
      )}

      <div className="flex flex-wrap gap-x-5 gap-y-3 justify-center items-center min-h-32 p-4 bg-surface rounded-xl">
        {entries.map(([word, count]) => (
          <span
            key={word}
            title={`${count} player${count !== 1 ? 's' : ''}`}
            className={cn(
              sizeClass(count),
              'transition-colors',
              isCorrectWord(word) ? 'text-success-fg underline decoration-2' : 'text-fg-secondary'
            )}
          >
            {word}
          </span>
        ))}
        {entries.length === 0 && (
          <p className="text-fg-muted text-xl">No answers submitted</p>
        )}
      </div>

      <p className="text-fg-muted text-xl text-right">
        {totalAnswered} / {totalPlayers} answered
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bar Chart — for multiple_choice and true_false
// ---------------------------------------------------------------------------

interface BarChartProps {
  bars: { letter: string; content: React.ReactNode | null; count: number; correct: boolean | null }[];
  totalAnswered: number;
  totalPlayers: number;
}

function AnswerBarChart({ bars, totalAnswered, totalPlayers }: BarChartProps) {
  const maxCount = Math.max(...bars.map(b => b.count), 1);

  return (
    <div className="w-full max-w-2xl space-y-3">
      {bars.map((bar, i) => {
        const pct = Math.round((bar.count / maxCount) * 100);
        // Incorrect uses border-strong so the fill stays visible on the surface-sunken track.
        const barColor =
          bar.correct === true
            ? 'bg-success-solid'
            : bar.correct === false
            ? 'bg-border-strong'
            : 'bg-primary';

        return (
          <div key={i} className="flex items-center gap-3 text-xl">
            <span className="text-fg-secondary font-bold font-mono min-w-8 text-right shrink-0">
              {bar.letter}
            </span>
            {bar.content !== null && (
              <span className="text-fg-secondary font-semibold shrink-0 max-w-[24rem] break-words flex items-center">
                {bar.content}
              </span>
            )}
            {/* The fill never contains text; the count has its own column at the row end. */}
            <div className="flex-1 bg-surface-sunken rounded-full h-10 overflow-hidden">
              <div
                className={cn('h-full rounded-full transition-all duration-500', barColor)}
                style={{ width: `${Math.max(pct, bar.count > 0 ? 4 : 0)}%` }}
              />
            </div>
            {bar.correct === true && (
              <span className="text-success-fg font-semibold shrink-0">✓ Correct</span>
            )}
            <span
              className={cn(
                'w-16 shrink-0 text-right text-xl font-bold tabular-nums',
                bar.count > 0 ? 'text-fg' : 'text-fg-muted'
              )}
            >
              {bar.count}
            </span>
          </div>
        );
      })}

      <p className="text-fg-muted text-xl text-right pt-1">
        {totalAnswered} / {totalPlayers} answered
      </p>
    </div>
  );
}

function buildBars(
  reveal: AnswerReveal,
  distribution: Record<string, number>,
  options: OptionItem[] | undefined,
): BarChartProps['bars'] {
  if (reveal.type === 'multiple_choice') {
    const opts = options ?? [];
    return opts.map((opt, i) => ({
      letter: optionLabel(i),
      content: <OptionBarContent opt={opt} />,
      count: distribution[String(i)] ?? 0,
      correct: reveal.correctIndices.includes(i),
    }));
  }

  if (reveal.type === 'multi_select') {
    const opts = options ?? [];
    return opts.map((opt, i) => ({
      letter: optionLabel(i),
      content: <OptionBarContent opt={opt} />,
      count: distribution[String(i)] ?? 0,
      correct: (reveal.answerPoints[i] ?? 0) > 0,
    }));
  }

  if (reveal.type === 'true_false') {
    return [
      { letter: 'True', content: null, count: distribution['true'] ?? 0, correct: reveal.correctValue === true },
      { letter: 'False', content: null, count: distribution['false'] ?? 0, correct: reveal.correctValue === false },
    ];
  }

  // completeness (non-FITB) — no right/wrong
  if (options && options.length > 0) {
    return options.map((opt, i) => ({
      letter: optionLabel(i),
      content: <OptionBarContent opt={opt} />,
      count: distribution[String(i)] ?? 0,
      correct: null,
    }));
  }

  if ('true' in distribution || 'false' in distribution) {
    return [
      { letter: 'True', content: null, count: distribution['true'] ?? 0, correct: null },
      { letter: 'False', content: null, count: distribution['false'] ?? 0, correct: null },
    ];
  }

  return [];
}

// ---------------------------------------------------------------------------
// Histogram — for numeric_estimate
// ---------------------------------------------------------------------------

interface NumericHistogramProps {
  distribution: Record<string, number>;
  // null under COMPLETENESS — there's no target value, every guess is equally "correct".
  correctValue: number | null;
  totalAnswered: number;
  totalPlayers: number;
}

function NumericHistogram({
  distribution,
  correctValue,
  totalAnswered,
  totalPlayers,
}: NumericHistogramProps) {
  const values: number[] = [];
  for (const [k, c] of Object.entries(distribution)) {
    for (let i = 0; i < c; i++) values.push(Number(k));
  }
  if (values.length === 0) {
    return <p className="text-fg-muted text-xl">No answers submitted</p>;
  }

  // buildBuckets assumes a 0-based integer range (it was built for score distributions), which
  // most numeric_estimate domains aren't (e.g. a "what year" guess sitting near 1969, not 0) — so
  // shift by the domain's own minimum before bucketing, then shift bucket labels back for display.
  const min = correctValue !== null ? Math.min(...values, correctValue) : Math.min(...values);
  const shifted = values.map((v) => Math.round(v - min));
  const correctShifted = correctValue !== null ? Math.round(correctValue - min) : null;
  const ceiling = Math.max(...shifted, correctShifted ?? 0, 1);
  const buckets = buildBuckets(shifted, ceiling);
  const maxCount = Math.max(...buckets.map((b) => b.count), 1);

  return (
    <div className="w-full max-w-2xl">
      <div className="flex items-end gap-2 h-40">
        {buckets.map((bucket, i) => {
          const heightPct = (bucket.count / maxCount) * 100;
          const containsCorrect =
            correctShifted !== null &&
            correctShifted >= bucket.rangeStart &&
            correctShifted <= bucket.rangeEnd;
          const rangeStart = bucket.rangeStart + min;
          const rangeEnd = bucket.rangeEnd + min;
          return (
            <div key={i} className="flex-1 flex flex-col items-center gap-1">
              <span className="text-fg-secondary text-xl font-semibold">
                {bucket.count > 0 ? bucket.count : ''}
              </span>
              <div className="w-full bg-surface-sunken rounded-t-lg relative" style={{ height: '120px' }}>
                <div
                  className={cn(
                    'absolute bottom-0 left-0 right-0 rounded-t-lg transition-all duration-500',
                    containsCorrect ? 'bg-success-solid' : 'bg-primary'
                  )}
                  style={{ height: `${Math.max(heightPct, bucket.count > 0 ? 4 : 0)}%` }}
                />
              </div>
              <span className="text-fg-muted text-xl">
                {rangeStart === rangeEnd ? `${rangeStart}` : `${rangeStart}–${rangeEnd}`}
              </span>
            </div>
          );
        })}
      </div>
      {correctValue !== null && (
        <p className="text-fg-muted text-xl text-center mt-2">
          Correct value: <span className="text-success-fg font-semibold">{correctValue}</span>
        </p>
      )}
      <p className="text-fg-muted text-xl text-right mt-1">
        {totalAnswered} / {totalPlayers} answered
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Heatmap — for click_region
// ---------------------------------------------------------------------------

type Tier = 'full' | 'partial' | 'miss' | 'any';

// Tier → fill, as complete literal class strings (Tailwind static-class rule). GameOverPage's
// click_region tier bars use the same mapping.
const TIER_FILL: Record<Tier, string> = {
  full: 'bg-success-solid',
  partial: 'bg-warning-solid',
  any: 'bg-primary',
  miss: 'bg-danger-solid',
};

// Dark canvas ring + light fg hairline at full strength, so at least one contrasts with any
// image pixel. Opacity goes on the inner fill only, never on the ringed element.
const DOT_RING = 'rounded-full ring-2 ring-canvas outline outline-1 outline-offset-2 outline-fg';

function TierSwatch({ tier }: { tier: Tier }) {
  return (
    <span className={cn('relative inline-block w-4 h-4 shrink-0', DOT_RING)} aria-hidden="true">
      <span className={cn('absolute inset-0 rounded-full', TIER_FILL[tier])} />
    </span>
  );
}

function ClickRegionHeatmap({
  imageUrl,
  distribution,
}: {
  imageUrl: string;
  distribution: Record<string, number>;
}) {
  const cells = Object.entries(distribution).map(([key, count]) => {
    const [xy, tier] = key.split(':');
    const [xs, ys] = xy.split('_');
    return { x: Number(xs), y: Number(ys), tier: tier as Tier, count };
  });
  const maxCount = Math.max(...cells.map((c) => c.count), 1);
  // 'any' is a COMPLETENESS tap — no target to score against, so it's neither a hit nor a miss.
  const isParticipation = cells.some((c) => c.tier === 'any');
  const tierTotal = (tier: Tier) => cells.filter((c) => c.tier === tier).reduce((sum, c) => sum + c.count, 0);
  const legend: { tier: Tier; label: string }[] = isParticipation
    ? [{ tier: 'any', label: 'Taps' }]
    : [
        { tier: 'full', label: 'Full credit' },
        { tier: 'partial', label: 'Partial' },
        { tier: 'miss', label: 'Miss' },
      ];

  return (
    <div className="max-w-2xl w-full flex flex-col items-center gap-4">
      <div className="relative inline-block w-full">
        <img src={imageUrl} className="w-full rounded-xl border border-border" alt="" />
        {cells.map((cell, i) => (
          <div
            key={i}
            className={cn('absolute pointer-events-none', DOT_RING)}
            style={{
              left: `${cell.x * 100}%`,
              top: `${cell.y * 100}%`,
              width: '6%',
              height: '6%',
              transform: 'translate(-50%, -50%)',
            }}
            title={`${cell.count} tap${cell.count !== 1 ? 's' : ''} (${cell.tier})`}
          >
            <div
              className={cn('absolute inset-0 rounded-full', TIER_FILL[cell.tier])}
              style={{ opacity: Math.max(0.25, cell.count / maxCount) }}
            />
          </div>
        ))}
      </div>
      {cells.length === 0 ? (
        <p className="text-fg-muted text-xl">No answers submitted</p>
      ) : (
        <ul className="flex flex-wrap justify-center gap-x-8 gap-y-2 text-xl text-fg-secondary">
          {legend.map(({ tier, label }) => (
            <li key={tier} className="flex items-center gap-3">
              <TierSwatch tier={tier} />
              <span>
                {label} <span className="font-bold text-fg tabular-nums">{tierTotal(tier)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ResultsPage() {
  const { questionResults, currentQuestion, autoAdvance, emitAdvance } = useGame();
  const [countdown, setCountdown] = useState(RESULTS_DISPLAY_SECONDS);

  const isLast = currentQuestion
    ? currentQuestion.questionNumber >= currentQuestion.totalQuestions
    : false;

  useEffect(() => {
    if (!autoAdvance) return;
    setCountdown(RESULTS_DISPLAY_SECONDS);
    const interval = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) { clearInterval(interval); emitAdvance(); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [autoAdvance, questionResults, emitAdvance]);

  const isFitb = currentQuestion?.type === 'fill_in_the_blank';
  const isNumeric = currentQuestion?.type === 'numeric_estimate';
  const isClickRegion = currentQuestion?.type === 'click_region';

  const bars =
    !isFitb && !isNumeric && !isClickRegion && questionResults
      ? buildBars(
          questionResults.answerReveal,
          questionResults.answerDistribution,
          currentQuestion?.config?.options,
        )
      : [];

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8 gap-8">
      <h2 className="text-heading-1 text-fg">
        Question {currentQuestion?.questionNumber} Results
      </h2>

      {currentQuestion && (
        <p className="text-heading-3 text-fg-secondary text-center max-w-2xl">
          {currentQuestion.prompt}
        </p>
      )}

      {questionResults && isFitb ? (
        <WordCloud
          distribution={questionResults.answerDistribution}
          answerReveal={questionResults.answerReveal}
          totalAnswered={questionResults.totalAnswered}
          totalPlayers={questionResults.totalPlayers}
        />
      ) : questionResults && isNumeric ? (
        <NumericHistogram
          distribution={questionResults.answerDistribution}
          correctValue={
            questionResults.answerReveal.type === 'numeric_estimate'
              ? questionResults.answerReveal.correctValue
              : null
          }
          totalAnswered={questionResults.totalAnswered}
          totalPlayers={questionResults.totalPlayers}
        />
      ) : questionResults && isClickRegion && currentQuestion?.config.image ? (
        <ClickRegionHeatmap
          imageUrl={toDataUri(currentQuestion.config.image)}
          distribution={questionResults.answerDistribution}
        />
      ) : questionResults ? (
        <AnswerBarChart
          bars={bars}
          totalAnswered={questionResults.totalAnswered}
          totalPlayers={questionResults.totalPlayers}
        />
      ) : null}

      <div className="flex flex-col items-center gap-2">
        <Button size="xl" onClick={emitAdvance} className="px-10">
          {isLast ? 'Show Final Results' : 'Next Question'}
        </Button>
        {autoAdvance && (
          <p className="text-fg-muted text-xl tabular-nums">
            Auto-advancing in {countdown}s
          </p>
        )}
      </div>
    </div>
  );
}
