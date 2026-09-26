import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';

export default function GamesPage() {
  const navigate = useNavigate();

  return (
    <div className="p-8 max-w-4xl">
      <Button variant="ghost" size="sm" onClick={() => navigate('/home')} className="mb-4">
        <ArrowLeft size={14} className="mr-1" /> Back to Home
      </Button>
      <Card>
        <CardHeader><h2 className="text-2xl font-bold text-slate-100">Manage Games</h2></CardHeader>
        <CardContent>
          <p className="text-slate-400">
            Coming in T4 Phase D — this page will list, create, edit and import games, once the
            host-scoped <code className="text-slate-300">/api/game/games</code> routes exist.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
