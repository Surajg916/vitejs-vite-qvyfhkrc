import { useEffect, useState } from 'react';

type Suit = '♥' | '♦' | '♣' | '♠';
type Rank =
  | 'A'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K';

type Card = { suit: Suit; rank: Rank; id: string };
type Player = { name: string; hand: Card[]; human: boolean };

type PendingJack = {
  playerIndex: number;
  advanceSteps: number;
};

const suits: Suit[] = ['♥', '♦', '♣', '♠'];
const ranks: Rank[] = [
  'A',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
];

const isRedJack = (c: Card) =>
  c.rank === 'J' && (c.suit === '♥' || c.suit === '♦');

const isBlackJack = (c: Card) =>
  c.rank === 'J' && (c.suit === '♣' || c.suit === '♠');

const isTrickCard = (c: Card) => ['2', '7', '8', 'Q', 'J'].includes(c.rank);

function createDeck(): Card[] {
  return suits
    .flatMap((suit) =>
      ranks.map((rank) => ({
        suit,
        rank,
        id: `${suit}-${rank}-${Math.random()}`,
      }))
    )
    .sort(() => Math.random() - 0.5);
}

export default function App() {
  const [players, setPlayers] = useState<Player[]>([]);
  const [deck, setDeck] = useState<Card[]>([]);
  const [pile, setPile] = useState<Card[]>([]);
  const [turn, setTurn] = useState(0);
  const [direction, setDirection] = useState(1);
  const [activeSuit, setActiveSuit] = useState<Suit>('♥');

  const [pickupTwo, setPickupTwo] = useState(0);
  const [blackJackPenalty, setBlackJackPenalty] = useState(0);
  const [followCard, setFollowCard] = useState<Card | null>(null);

  const [pendingJack, setPendingJack] = useState<PendingJack | null>(null);

  const [winner, setWinner] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [started, setStarted] = useState(false);
  const [playerCount, setPlayerCount] = useState(2);

  function startGame(count: number) {
    const d = createDeck();

    const newPlayers: Player[] = Array.from({ length: count }, (_, i) => ({
      name: i === 0 ? 'You' : `Player ${i + 1}`,
      hand: d.splice(0, 7),
      human: i === 0,
    }));

    const openingIndex = d.findIndex((c) => !isTrickCard(c));
    const opening = d.splice(openingIndex >= 0 ? openingIndex : 0, 1)[0];

    setPlayers(newPlayers);
    setDeck(d);
    setPile([opening]);
    setTurn(0);
    setDirection(1);
    setActiveSuit(opening.suit);
    setPickupTwo(0);
    setBlackJackPenalty(0);
    setFollowCard(null);
    setPendingJack(null);
    setWinner(null);
    setMessage(`Starting card: ${opening.rank}${opening.suit}`);
    setStarted(true);
    setPlayerCount(count);
  }

  function nextIndex(from: number, steps = 1) {
    let result = from;

    for (let i = 0; i < steps; i++) {
      result = (result + direction + players.length) % players.length;
    }

    return result;
  }

  function drawFrom(amount: number, currentDeck: Card[], currentPile: Card[]) {
    let d = [...currentDeck];
    let p = [...currentPile];
    const drawn: Card[] = [];

    for (let i = 0; i < amount; i++) {
      if (d.length === 0) {
        if (p.length <= 1) break;

        const top = p[p.length - 1];
        d = p.slice(0, -1).sort(() => Math.random() - 0.5);
        p = [top];
      }

      if (!d.length) break;

      drawn.push(d.shift()!);
    }

    return { drawn, d, p };
  }

  function canPlay(card: Card) {
    const top = pile[pile.length - 1];

    if (!top) return true;

    if (blackJackPenalty > 0) {
      return isBlackJack(card) || isRedJack(card);
    }

    if (pickupTwo > 0) {
      return card.rank === '2';
    }

    if (followCard) {
      return (
        card.suit === followCard.suit ||
        card.rank === followCard.rank ||
        card.rank === 'J'
      );
    }

    if (card.rank === 'J') return true;

    return card.suit === activeSuit || card.rank === top.rank;
  }

  function addCardsToPlayer(index: number, cards: Card[]) {
    setPlayers((prev) =>
      prev.map((p, i) =>
        i === index ? { ...p, hand: [...p.hand, ...cards] } : p
      )
    );
  }

  function advance(steps = 1) {
    setTurn(nextIndex(turn, steps));
  }

  // Suit selection must finish before the turn moves.
  function selectSuit(suit: Suit) {
    if (!pendingJack) return;

    const jackPlayer = pendingJack.playerIndex;
    const steps = pendingJack.advanceSteps;

    setActiveSuit(suit);

    setMessage(`${players[jackPlayer].name} changed the suit to ${suit}`);

    if (players[jackPlayer].hand.length === 0) {
      const result = drawFrom(1, deck, pile);

      addCardsToPlayer(jackPlayer, result.drawn);
      setDeck(result.d);
      setPile(result.p);

      setMessage(
        `${players[jackPlayer].name} must draw a card after playing a Jack.`
      );
    }

    // Clear pending selection only after the suit has been chosen.
    setPendingJack(null);

    // Advance from the player who played the Jack.
    setTurn(nextIndex(jackPlayer, steps));
  }

  function playCard(playerIndex: number, cardIndex: number) {
    // Block all card plays while suit selection is pending.
    if (winner || pendingJack !== null) return;

    const player = players[playerIndex];
    if (!player) return;

    const card = player.hand[cardIndex];
    if (!card) return;

    if (!canPlay(card)) {
      if (playerIndex === 0) setMessage('You cannot play that card.');
      return;
    }

    const newPlayers = [...players];

    newPlayers[playerIndex] = {
      ...player,
      hand: player.hand.filter((_, i) => i !== cardIndex),
    };

    setPlayers(newPlayers);
    setPile((prev) => [...prev, card]);
    setMessage(`${player.name} played ${card.rank}${card.suit}`);

    // BLACK JACK
    if (isBlackJack(card)) {
      setBlackJackPenalty((prev) => prev + 7);
      setPickupTwo(0);
      setFollowCard(null);

      // Freeze turn progression until suit selection is completed.
      setPendingJack({
        playerIndex,
        advanceSteps: 1,
      });

      setMessage(
        `${player.name} played Black Jack! 7-card penalty and suit change.`
      );

      return;
    }

    // RED JACK
    if (isRedJack(card)) {
      if (blackJackPenalty > 0) {
        setBlackJackPenalty(0);
        setMessage(`${player.name} cancelled the Black Jack penalty!`);
      }

      setPickupTwo(0);
      setFollowCard(null);

      // Freeze turn progression until suit selection is completed.
      setPendingJack({
        playerIndex,
        advanceSteps: 1,
      });

      return;
    }

    // TWO
    if (card.rank === '2') {
      setPickupTwo((prev) => prev + 2);
      setFollowCard(null);
      advance();
      return;
    }

    // SEVEN
    if (card.rank === '7') {
      setFollowCard(null);
      advance(2);
      return;
    }

    // EIGHT / QUEEN
    if (card.rank === '8' || card.rank === 'Q') {
      setFollowCard(card);
      advance();
      return;
    }

    // TEN: reverse direction in 3+ players.
    if (card.rank === '10' && players.length >= 3) {
      setDirection((prev) => prev * -1);
      setFollowCard(null);
      advance();
      return;
    }

    setFollowCard(null);

    // Winning on a normal card.
    if (newPlayers[playerIndex].hand.length === 0 && !isTrickCard(card)) {
      setWinner(player.name);
      setMessage(`${player.name} wins!`);
      return;
    }

    advance();
  }

  function drawOne() {
    // No drawing during a pending Jack selection.
    if (winner || pendingJack !== null) return;

    const player = players[turn];
    if (!player) return;

    // Black Jack penalty pickup.
    if (blackJackPenalty > 0) {
      const amount = blackJackPenalty;

      setBlackJackPenalty(0);
      setFollowCard(null);

      const result = drawFrom(amount, deck, pile);

      addCardsToPlayer(turn, result.drawn);
      setDeck(result.d);
      setPile(result.p);

      setMessage(`${player.name} picked up ${result.drawn.length} cards.`);
      advance();

      return;
    }

    // Pickup-two penalty.
    if (pickupTwo > 0) {
      const amount = pickupTwo;

      setPickupTwo(0);

      const result = drawFrom(amount, deck, pile);

      addCardsToPlayer(turn, result.drawn);
      setDeck(result.d);
      setPile(result.p);

      setMessage(`${player.name} picked up ${result.drawn.length} cards.`);
      advance();

      return;
    }

    // Failure to follow an 8 or Queen.
    if (followCard) {
      const amount = pile.length;

      setFollowCard(null);

      const result = drawFrom(amount, deck, pile);

      addCardsToPlayer(turn, result.drawn);
      setDeck(result.d);
      setPile(result.p);

      setMessage(`${player.name} picked up the pile.`);
      advance();

      return;
    }

    // Normal draw.
    const result = drawFrom(1, deck, pile);

    addCardsToPlayer(turn, result.drawn);
    setDeck(result.d);
    setPile(result.p);

    setMessage(`${player.name} drew a card.`);
    advance();
  }

  function aiTurn() {
    // Independent safety check: AI cannot act during Jack selection.
    if (!started || winner || pendingJack !== null || turn === 0) {
      return;
    }

    const player = players[turn];
    if (!player) return;

    const index = player.hand.findIndex((card) => canPlay(card));

    if (index !== -1) {
      playCard(turn, index);
    } else {
      drawOne();
    }
  }

  // AI chooses a suit for its own Jack.
  useEffect(() => {
    if (pendingJack === null || pendingJack.playerIndex === 0 || winner) {
      return;
    }

    const timer = setTimeout(() => {
      selectSuit(suits[Math.floor(Math.random() * suits.length)]);
    }, 800);

    return () => clearTimeout(timer);
  }, [pendingJack, winner]);

  // AI turn: explicitly blocked while any Jack suit is pending.
  useEffect(() => {
    if (!started || winner || pendingJack !== null || turn === 0) {
      return;
    }

    const timer = setTimeout(() => {
      aiTurn();
    }, 800);

    return () => clearTimeout(timer);
  }, [
    turn,
    players,
    pile,
    deck,
    activeSuit,
    pickupTwo,
    blackJackPenalty,
    followCard,
    pendingJack,
    winner,
    started,
  ]);

  function resetGame() {
    setStarted(false);
    setPlayers([]);
    setPile([]);
    setDeck([]);
    setWinner(null);
    setMessage('');
    setPendingJack(null);
    setBlackJackPenalty(0);
    setPickupTwo(0);
    setFollowCard(null);
  }

  const topCard = pile[pile.length - 1];

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#111827',
        color: 'white',
        fontFamily: 'Arial, sans-serif',
        padding: 20,
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <h1 style={{ textAlign: 'center', fontSize: 36 }}>
          ♠ British Blackjack ♥
        </h1>

        <p style={{ textAlign: 'center', color: '#9ca3af' }}>The card game</p>

        {!started ? (
          <div
            style={{
              background: '#1f2937',
              borderRadius: 16,
              padding: 25,
              textAlign: 'center',
              marginTop: 30,
            }}
          >
            <h2>Start a Game</h2>

            <label>Number of players</label>

            <select
              value={playerCount}
              onChange={(e) => setPlayerCount(Number(e.target.value))}
              style={{
                display: 'block',
                margin: '15px auto',
                padding: 12,
                fontSize: 18,
                borderRadius: 8,
              }}
            >
              {[2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} Players
                </option>
              ))}
            </select>

            <button
              onClick={() => startGame(playerCount)}
              style={{
                background: '#16a34a',
                color: 'white',
                padding: '14px 30px',
                fontSize: 20,
                border: 'none',
                borderRadius: 10,
                cursor: 'pointer',
              }}
            >
              Start Game
            </button>
          </div>
        ) : (
          <>
            {/* PLAYER STATUS */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                gap: 10,
                marginTop: 20,
              }}
            >
              {players.map((player, i) => (
                <div
                  key={i}
                  style={{
                    background: turn === i ? '#166534' : '#1f2937',
                    padding: 15,
                    borderRadius: 12,
                    border:
                      turn === i
                        ? '2px solid #4ade80'
                        : '2px solid transparent',
                  }}
                >
                  <strong>{player.name}</strong>
                  <p>{player.hand.length} cards</p>
                  {turn === i && <p>⬅ Their turn</p>}
                </div>
              ))}
            </div>

            {/* TABLE */}
            <div
              style={{
                background: '#1f2937',
                borderRadius: 16,
                padding: 20,
                marginTop: 20,
                textAlign: 'center',
              }}
            >
              <h2>Table</h2>

              <div style={{ fontSize: 55, margin: 20 }}>
                {topCard ? `${topCard.rank}${topCard.suit}` : '—'}
              </div>

              <p>
                <strong>Active suit:</strong>{' '}
                <span style={{ fontSize: 28 }}>{activeSuit}</span>
              </p>

              {pickupTwo > 0 && (
                <p style={{ color: '#fbbf24' }}>
                  Pickup-two penalty: {pickupTwo}
                </p>
              )}

              {blackJackPenalty > 0 && (
                <p style={{ color: '#f87171' }}>
                  Black Jack penalty: {blackJackPenalty} cards
                </p>
              )}

              {followCard && (
                <p style={{ color: '#60a5fa' }}>
                  Follow {followCard.rank}
                  {followCard.suit}
                </p>
              )}

              <div
                style={{
                  background: '#374151',
                  borderRadius: 10,
                  padding: 15,
                  marginTop: 15,
                }}
              >
                {message}
              </div>

              {/* HUMAN JACK SUIT SELECTION */}
              {pendingJack !== null && pendingJack.playerIndex === 0 && (
                <div
                  style={{
                    background: '#0f172a',
                    border: '3px solid #22c55e',
                    borderRadius: 16,
                    padding: 20,
                    marginTop: 20,
                  }}
                >
                  <h2>Choose the new suit</h2>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'center',
                      flexWrap: 'wrap',
                      gap: 12,
                    }}
                  >
                    {suits.map((suit) => (
                      <button
                        key={suit}
                        onClick={() => selectSuit(suit)}
                        style={{
                          fontSize: 36,
                          minWidth: 75,
                          padding: '15px 22px',
                          borderRadius: 12,
                          cursor: 'pointer',
                          background: 'white',
                          color:
                            suit === '♥' || suit === '♦'
                              ? '#dc2626'
                              : '#111827',
                          border: '2px solid #22c55e',
                        }}
                      >
                        {suit}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {turn === 0 && pendingJack === null && !winner && (
                <button
                  onClick={drawOne}
                  style={{
                    background: '#f59e0b',
                    color: '#111827',
                    padding: '12px 25px',
                    fontSize: 18,
                    border: 'none',
                    borderRadius: 10,
                    marginTop: 20,
                    cursor: 'pointer',
                  }}
                >
                  Draw Card
                </button>
              )}
            </div>

            {/* YOUR HAND */}
            <div
              style={{
                background: '#1f2937',
                borderRadius: 16,
                padding: 20,
                marginTop: 20,
              }}
            >
              <h2 style={{ textAlign: 'center' }}>Your Cards</h2>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  gap: 10,
                }}
              >
                {players[0]?.hand.map((card, index) => {
                  const playable = canPlay(card);

                  return (
                    <button
                      key={card.id}
                      disabled={
                        !playable ||
                        turn !== 0 ||
                        pendingJack !== null ||
                        !!winner
                      }
                      onClick={() => playCard(0, index)}
                      style={{
                        width: 80,
                        height: 115,
                        borderRadius: 12,
                        background: playable ? 'white' : '#9ca3af',
                        color:
                          card.suit === '♥' || card.suit === '♦'
                            ? '#dc2626'
                            : '#111827',
                        border: '2px solid #d1d5db',
                        cursor:
                          playable && turn === 0 && pendingJack === null
                            ? 'pointer'
                            : 'not-allowed',
                        opacity: playable ? 1 : 0.6,
                        fontSize: 24,
                        fontWeight: 'bold',
                      }}
                    >
                      {card.rank}
                      {card.suit}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* WINNER */}
            {winner && (
              <div
                style={{
                  background: '#166534',
                  borderRadius: 16,
                  padding: 25,
                  marginTop: 20,
                  textAlign: 'center',
                }}
              >
                <h2>{winner} wins!</h2>

                <button
                  onClick={() => startGame(playerCount)}
                  style={{
                    background: '#16a34a',
                    color: 'white',
                    padding: '14px 30px',
                    fontSize: 20,
                    border: 'none',
                    borderRadius: 10,
                    cursor: 'pointer',
                  }}
                >
                  New Game
                </button>
              </div>
            )}

            {/* END GAME */}
            <div style={{ textAlign: 'center', marginTop: 25 }}>
              <button
                onClick={resetGame}
                style={{
                  background: '#ef4444',
                  color: 'white',
                  padding: '12px 25px',
                  fontSize: 16,
                  border: 'none',
                  borderRadius: 10,
                  cursor: 'pointer',
                }}
              >
                End Game
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
