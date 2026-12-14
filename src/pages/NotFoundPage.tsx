import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="max-w-xl mx-auto p-8 text-center">
      <h1 className="text-2xl font-bold text-tactical-text mb-2">Página não encontrada</h1>
      <Link to="/" className="text-signal-cyan hover:underline">Voltar para os desafios</Link>
    </div>
  );
}
