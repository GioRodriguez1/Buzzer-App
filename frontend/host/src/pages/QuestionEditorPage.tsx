import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';

export default function QuestionEditorPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();

  return (
    <div className="p-8 max-w-4xl">
      <Button variant="ghost" size="sm" onClick={() => navigate('/games')} className="mb-4">
        <ArrowLeft size={14} className="mr-1" /> Back to Games
      </Button>
      <Card>
        <CardHeader><h2 className="text-2xl font-bold text-slate-100">Questions — Game {gameId}</h2></CardHeader>
        <CardContent>
          <p className="text-slate-400">
            Coming in T4 Phase D — this page will author all six question types, once the
            host-scoped <code className="text-slate-300">/api/game/games/&#123;id&#125;/questions</code>{' '}
            routes exist.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
