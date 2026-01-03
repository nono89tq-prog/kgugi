import React from 'react';
import Game from './components/Game';

const App: React.FC = () => {
  return (
    <div className="w-full h-screen bg-black overflow-hidden select-none">
      <Game />
    </div>
  );
};

export default App;
