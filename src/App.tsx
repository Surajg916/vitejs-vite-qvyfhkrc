import React, { useState, useEffect, useRef } from 'react';
import { supabase } from './supabase';

type Suit = '♠' | '♥' | '♦' | '♣';
type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';

type Card = { rank: Rank; suit: Suit };
type HistoryEntry = { card: Card; playerIndex: number };
type Player = { name: string; hand: Card[]; cardCount?: number; avatar?: string; color?: string; sketch?: string | null };
type RuleConfig = {
  startingCards: number; twoPenalty: number; stackTwos: boolean; sevenEffect: 'off'|'skip'|'draw2';
  eightEffect: 'off'|'follow'|'wild'|'skip'; tenReverse: boolean; blackJackPenalty: number;
  redJackEffect: 'off'|'cancel'|'changeSuit'|'both'; queenEffect: 'normal'|'skip'|'follow'|'swap';
  wildRank: 'off'|'A'|'8'|'Q'; drawUntilPlayable: boolean; playAfterDraw: boolean;
  multiSameRank: boolean; lastCardPenalty: number; allowFinishOnTrick: boolean; firstCardEffects: boolean;
};
type SavedRules = { name: string; rules: RuleConfig };
type StatBucket = { games: number; wins: number; losses: number; currentStreak: number; bestStreak: number };
type PlayerStats = { playerName: string; overall: StatBucket; byPlayerCount: Record<string, StatBucket>; byDifficulty: Record<string, StatBucket>; byPlayerCountAndDifficulty: Record<string, StatBucket>; updatedAt: number };
type StatsStore = Record<string, PlayerStats>;
const emptyBucket = (): StatBucket => ({ games: 0, wins: 0, losses: 0, currentStreak: 0, bestStreak: 0 });
const emptyPlayerStats = (playerName: string): PlayerStats => ({ playerName, overall: emptyBucket(), byPlayerCount: {}, byDifficulty: {}, byPlayerCountAndDifficulty: {}, updatedAt: Date.now() });
const updateBucket = (bucket: StatBucket, won: boolean) => { bucket.games += 1; if (won) { bucket.wins += 1; bucket.currentStreak += 1; bucket.bestStreak = Math.max(bucket.bestStreak, bucket.currentStreak); } else { bucket.losses += 1; bucket.currentStreak = 0; } };
const CLASSIC_RULES: RuleConfig = { startingCards:7, twoPenalty:2, stackTwos:true, sevenEffect:'skip', eightEffect:'follow', tenReverse:true, blackJackPenalty:7, redJackEffect:'both', queenEffect:'follow', wildRank:'off', drawUntilPlayable:false, playAfterDraw:false, multiSameRank:false, lastCardPenalty:-1, allowFinishOnTrick:false, firstCardEffects:false };
const PRESETS: Record<string, RuleConfig> = {
  'British Blackjack Classic': CLASSIC_RULES,
  'Crazy Eights Style': { ...CLASSIC_RULES, twoPenalty:2, stackTwos:true, sevenEffect:'off', eightEffect:'wild', tenReverse:false, blackJackPenalty:0, redJackEffect:'off', queenEffect:'skip', wildRank:'8', allowFinishOnTrick:true, lastCardPenalty:2 },
  'British Switch Style': { ...CLASSIC_RULES, twoPenalty:2, stackTwos:true, sevenEffect:'draw2', eightEffect:'skip', tenReverse:false, blackJackPenalty:7, redJackEffect:'both', queenEffect:'normal', wildRank:'A', drawUntilPlayable:false, allowFinishOnTrick:true, lastCardPenalty:2 },
  'Fully Custom': CLASSIC_RULES,
};

const suits: Suit[] = ['♠', '♥', '♦', '♣'];
const ranks: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

const red = (suit: Suit) => suit === '♥' || suit === '♦';
const isBlackJack = (card: Card) => card.rank === 'J' && !red(card.suit);
const isRedJack = (card: Card) => card.rank === 'J' && red(card.suit);
const isTrickCard = (card: Card) => ['2', '7', '8', 'Q', 'J'].includes(card.rank);

function makeDeck(): Card[] {
  return suits.flatMap((suit) => ranks.map((rank) => ({ rank, suit })));
}

function shuffle<T>(deck: T[]): T[] {
  const result = [...deck];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function canPlay(card: Card, game: any, rules: RuleConfig = CLASSIC_RULES): boolean {
  if (game.pickupTwo > 0) return rules.stackTwos && rules.twoPenalty > 0 && card.rank === '2';
  if (game.blackJackPenalty > 0) return (rules.blackJackPenalty > 0 && isBlackJack(card)) || ((rules.redJackEffect === 'cancel' || rules.redJackEffect === 'both') && isRedJack(card));

  if (game.followCard) {
    return card.suit === game.followCard.suit || card.rank === game.followCard.rank || card.rank === 'J';
  }

  if ((isBlackJack(card) && rules.blackJackPenalty > 0) || (isRedJack(card) && rules.redJackEffect !== 'off')) return true;
  if (rules.wildRank !== 'off' && card.rank === rules.wildRank) return true;
  return card.suit === game.activeSuit || card.rank === game.topCard.rank;
}

const cardColor = (suit: Suit) => red(suit) ? '#dc2626' : '#111827';
const playerColors = ['#0072B2', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#D55E00', '#F0E442', '#332288', '#882255', '#117733'];
const playerEmblems = ['🟡', '🔵', '🟣', '🟢', '🔴'];
const playerBadgeColor = (index: number, selections: number[] = [0, 1, 2, 3, 4]) => index < 0 ? '#64748b' : playerColors[selections[index] ?? (index % playerColors.length)];
const playerEmblem = (index: number) => index < 0 ? '🃏' : playerEmblems[index % playerEmblems.length];

function PlayingCard({
  card,
  onClick,
  disabled,
}: {
  card: Card;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        width: 78,
        height: 112,
        minWidth: 65,
        background: 'white',
        borderRadius: 12,
        border: '2px solid #d1d5db',
        color: cardColor(card.suit),
        fontSize: 25,
        fontWeight: 800,
        cursor: disabled ? 'default' : 'pointer',
        boxShadow: '0 3px 8px rgba(0,0,0,.2)',
        padding: 5,
      }}
    >
      <div style={{ textAlign: 'left', fontSize: 19 }}>{card.rank}</div>
      <div style={{ fontSize: 36 }}>{card.suit}</div>
      <div style={{ textAlign: 'right', fontSize: 19 }}>{card.rank}</div>
    </button>
  );
}

function SketchAvatarPad({onSave,savedSketch}:{onSave:(data:string)=>void;savedSketch:string|null}) {
  const canvasRef = useRef<HTMLCanvasElement|null>(null);
  const drawingRef = useRef(false);
  const getContext = () => canvasRef.current?.getContext('2d');
  function start(e:React.PointerEvent<HTMLCanvasElement>){drawingRef.current=true;const c=canvasRef.current;const ctx=getContext();if(!c||!ctx)return;const r=c.getBoundingClientRect();ctx.beginPath();ctx.moveTo((e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height);c.setPointerCapture(e.pointerId);}
  function move(e:React.PointerEvent<HTMLCanvasElement>){if(!drawingRef.current)return;const c=canvasRef.current;const ctx=getContext();if(!c||!ctx)return;const r=c.getBoundingClientRect();ctx.lineWidth=5;ctx.lineCap='round';ctx.strokeStyle='#111827';ctx.lineTo((e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height);ctx.stroke();}
  function stop(){drawingRef.current=false;}
  function clear(){const c=canvasRef.current;const ctx=getContext();if(c&&ctx)ctx.clearRect(0,0,c.width,c.height);}
  return <div style={{color:'white'}}><p>Sketch your own avatar below using your mouse or touch screen. This simple drawing can be saved as your session avatar.</p><canvas ref={canvasRef} width={360} height={360} onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} style={{width:'100%',maxWidth:360,aspectRatio:'1/1',background:'white',borderRadius:16,border:'2px solid #fbbf24',touchAction:'none',cursor:'crosshair'}}/><div style={{display:'flex',gap:10,justifyContent:'center',flexWrap:'wrap',marginTop:12}}><button onClick={clear} style={{padding:12,borderRadius:10,background:'#334155',color:'white',fontWeight:800}}>CLEAR</button><button onClick={()=>{const data=canvasRef.current?.toDataURL('image/png');if(data)onSave(data);}} style={{padding:12,borderRadius:10,background:'#16a34a',color:'white',fontWeight:800}}>SAVE SKETCH</button></div>{savedSketch&&<p style={{color:'#86efac'}}>A sketch was saved earlier this session.</p>}</div>;
}

export default function App() {
  const [playersCount, setPlayersCount] = useState(2);
  const [playerColorSelections, setPlayerColorSelections] = useState<number[]>([0, 1, 2, 3, 4]);
  const [setupStep, setSetupStep] = useState<'home' | 'mode' | 'online' | 'lobby' | 'players' | 'settings' | 'customize'>('home');
  const [profileName, setProfileName] = useState('Player 1');
  const [passPlayerNames, setPassPlayerNames] = useState(['Player 2', 'Player 3', 'Player 4', 'Player 5']);
  const [passNameModes, setPassNameModes] = useState<('custom' | 'random')[]>(['custom', 'custom', 'custom', 'custom']);
  const [clanTag, setClanTag] = useState('');
  const [profileColor, setProfileColor] = useState(0);
  const [profileAvatar, setProfileAvatar] = useState('🦸');
  const [customSketch, setCustomSketch] = useState<string | null>(null);
  const [customizeTab, setCustomizeTab] = useState<'characters' | 'sketch'>('characters');
  const [gameMode, setGameMode] = useState<'local' | 'pass' | 'online'>('local');
  const [roomCode, setRoomCode] = useState('');
  const [roomId, setRoomId] = useState<string | null>(null);
  const [roomPlayers, setRoomPlayers] = useState<{
    seat: number;
    display_name: string;
    avatar: string | null;
    user_id: string;
  }[]>([]);
  const [joinRoomCode, setJoinRoomCode] = useState('');
const [joinRoomLoading, setJoinRoomLoading] = useState(false);
const [roomLoading, setRoomLoading] = useState(false);
const [roomError, setRoomError] = useState('');
  const [aiSpeed, setAiSpeed] = useState<'fast' | 'realistic'>('fast');
  const [aiDifficulty, setAiDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [tableStyle, setTableStyle] = useState<'messy' | 'neat'>('messy');
  const [feltColor, setFeltColor] = useState('#166534');
  const [rulePreset, setRulePreset] = useState('British Blackjack Classic');
  const [rules, setRules] = useState<RuleConfig>(CLASSIC_RULES);
  const [savedRulePresets, setSavedRulePresets] = useState<SavedRules[]>([]);
  const [presetName, setPresetName] = useState('My Rules');
  const [showRuleEditor, setShowRuleEditor] = useState(false);
  const [, setDrawnCanPlay] = useState(false);
  const feltOptions = [{name:'Classic Green',color:'#166534'},{name:'Royal Blue',color:'#1e40af'},{name:'Burgundy Red',color:'#991b1b'},{name:'Royal Purple',color:'#6b21a8'},{name:'Black',color:'#111827'},{name:'Teal',color:'#115e59'}];
  const [playedHistory, setPlayedHistory] = useState<HistoryEntry[]>([]);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [showCurrentRules, setShowCurrentRules] = useState(false);
  const [players, setPlayers] = useState<Player[]>([]);
  const [myOnlineSeat, setMyOnlineSeat] = useState<number>(0);
const [onlineMoveLoading, setOnlineMoveLoading] = useState(false);
const [deck, setDeck] = useState<Card[]>([]);
const [onlineDeckCount, setOnlineDeckCount] = useState(0);
const [pile, setPile] = useState<Card[]>([]);
  const [turn, setTurn] = useState(0);
  const [direction, setDirection] = useState(1);
  const [activeSuit, setActiveSuit] = useState<Suit>('♠');

  const [choosingSuit, setChoosingSuit] = useState(false);
  const [, setChosenSuit] = useState<Suit | null>(null);
  const [pickupTwo, setPickupTwo] = useState(0);
  const [blackJackPenalty, setBlackJackPenalty] = useState(0);
  const [followCard, setFollowCard] = useState<Card | null>(null);
  const [message, setMessage] = useState('Welcome to British Blackjack!');
  const [started, setStarted] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [winner, setWinner] = useState<string | null>(null);
  const [statsStore, setStatsStore] = useState<StatsStore>({});
  const [showResults, setShowResults] = useState(false);
  const [showLeaderboards, setShowLeaderboards] = useState(false);
  const [leaderboardPlayerCount, setLeaderboardPlayerCount] = useState('all');
  const [leaderboardDifficulty, setLeaderboardDifficulty] = useState('all');
  const recordedWinnerRef = useRef<string | null>(null);
  const [lastCardCalled, setLastCardCalled] = useState<number | null>(null);
  const [lastCardGrace, setLastCardGrace] = useState(false);
  const [lastCardTimer, setLastCardTimer] = useState(5);
  const [handoffCountdown, setHandoffCountdown] = useState(0);

  const topCard = pile[pile.length - 1];
  

  useEffect(() => {
    try { const raw = localStorage.getItem('britishBlackjackPlayerStats'); if (raw) setStatsStore(JSON.parse(raw)); } catch { /* ignore invalid saved statistics */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem('britishBlackjackPlayerStats', JSON.stringify(statsStore)); } catch { /* storage may be unavailable */ }
  }, [statsStore]);

  useEffect(() => {
    if (!winner || recordedWinnerRef.current === winner) return;
    recordedWinnerRef.current = winner;
    setShowResults(true);
    const winnerName = winner;
    const humanPlayers = gameMode === 'local' ? players.slice(0, 1) : players;
    const difficultyKey = gameMode === 'local' ? aiDifficulty : 'not-applicable';
    setStatsStore(previous => {
      const next: StatsStore = { ...previous };
      humanPlayers.forEach(player => {
        const key = player.name.trim().toLowerCase();
        if (!key) return;
        const record = next[key] ? { ...next[key], overall: { ...next[key].overall }, byPlayerCount: { ...next[key].byPlayerCount }, byDifficulty: { ...next[key].byDifficulty }, byPlayerCountAndDifficulty: { ...(next[key].byPlayerCountAndDifficulty || {}) } } : emptyPlayerStats(player.name);
        const won = player.name === winnerName;
        updateBucket(record.overall, won);
        const countKey = String(players.length);
        record.byPlayerCount[countKey] = { ...(record.byPlayerCount[countKey] || emptyBucket()) };
        updateBucket(record.byPlayerCount[countKey], won);
        if (difficultyKey !== 'not-applicable') {
          record.byDifficulty[difficultyKey] = { ...(record.byDifficulty[difficultyKey] || emptyBucket()) };
          updateBucket(record.byDifficulty[difficultyKey], won);
          const combinedKey = `${countKey}-${difficultyKey}`;
          record.byPlayerCountAndDifficulty[combinedKey] = { ...(record.byPlayerCountAndDifficulty[combinedKey] || emptyBucket()) };
          updateBucket(record.byPlayerCountAndDifficulty[combinedKey], won);
        }
        record.playerName = player.name;
        record.updatedAt = Date.now();
        next[key] = record;
      });
      return next;
    });
  }, [winner, players, gameMode, aiDifficulty]);
  
  useEffect(() => {
    if (setupStep !== 'lobby' || !roomId || started) return;

    let cancelled = false;

    const loadRoomPlayers = async () => {
      const { data, error } = await supabase
        .from('game_room_players')
        .select('seat, display_name, avatar, user_id')
        .eq('room_id', roomId)
        .order('seat', { ascending: true });

      if (cancelled) return;

      if (error) {
        setRoomError(error.message);
        return;
      }

      if (data) {
        setRoomPlayers(data);
      }

      const { data: room, error: roomError } = await supabase
        .from('game_rooms')
        .select('status, public_state')
        .eq('id', roomId)
        .single();

      if (cancelled) return;

      if (roomError) {
        setRoomError(roomError.message);
        return;
      }

      if (room.status !== 'playing') return;

      try {
        const { data: { user }, error: userError } =
          await supabase.auth.getUser();

        if (userError) throw userError;
        if (!user) throw new Error('Player identity not found.');

        const { data: mySeat, error: seatError } = await supabase
          .from('game_room_players')
          .select('seat')
          .eq('room_id', roomId)
          .eq('user_id', user.id)
          .single();

        if (seatError) throw seatError;

        const { data: privateData, error: privateError } = await supabase
          .from('game_player_private_state')
          .select('private_state')
          .eq('room_id', roomId)
          .eq('user_id', user.id)
          .single();

        if (privateError) throw privateError;
        

        if (cancelled) return;

        const publicState = room.public_state as any;
        setFeltColor(publicState.feltColor || '#166534');
setTableStyle(publicState.tableStyle || 'messy');
const privateState = privateData.private_state as {
  hand: Card[];
  deck: Card[];
};
        const myPlayerIndex = mySeat.seat - 1;
        setMyOnlineSeat(myPlayerIndex);

        const loadedPlayers: Player[] = publicState.players.map(
          (player: Omit<Player, 'hand'>, index: number) => ({
            ...player,
            hand: index === myPlayerIndex ? privateState.hand : []
          })
        );

        setPlayers(loadedPlayers);
        setPlayersCount(loadedPlayers.length);
        setDeck([]);
        setOnlineDeckCount(privateState.deck?.length ?? publicState.drawPileCount ?? 0);
        setPile(publicState.pile);
        setPlayedHistory(publicState.playedHistory || []);
        setTurn(publicState.turn);
        setDirection(publicState.direction);
        setActiveSuit(publicState.activeSuit);
        setPickupTwo(publicState.pickupTwo || 0);
        setBlackJackPenalty(publicState.blackJackPenalty || 0);
        setFollowCard(null);
        setWinner(null);
        setPaused(false);
        setGameMode('online');
        setMessage('Game started! Good luck!');
        setStarted(true);
        setSetupStep('players');

      } catch (error) {
        if (!cancelled) {
          setRoomError(
            (error as { message?: string }).message ||
            'Could not load the online game.'
          );
        }
      }
    };

    loadRoomPlayers();

    const interval = window.setInterval(loadRoomPlayers, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [setupStep, roomId, started]);

  useEffect(() => {
    if (gameMode !== 'online' || !started || !roomId) return;

    let cancelled = false;

    const syncOnlineGame = async () => {
      try {
        const { data: { user }, error: userError } =
          await supabase.auth.getUser();

        if (userError) throw userError;
        if (!user) throw new Error('Player identity not found.');

        const [
          { data: room, error: roomError },
          { data: privateData, error: privateError },
          { data: seatData, error: seatError }
        ] = await Promise.all([
          supabase
            .from('game_rooms')
            .select('status, public_state')
            .eq('id', roomId)
            .single(),

          supabase
            .from('game_player_private_state')
            .select('private_state')
            .eq('room_id', roomId)
            .eq('user_id', user.id)
            .single(),

          supabase
            .from('game_room_players')
            .select('seat')
            .eq('room_id', roomId)
            .eq('user_id', user.id)
            .single()
        ]);

        if (roomError) throw roomError;
        if (privateError) throw privateError;
        if (seatError) throw seatError;
        if (cancelled || !room || room.status !== 'playing') return;

        const publicState = room.public_state as any;
        const privateState = privateData.private_state as {
          hand: Card[];
        };

        const myIndex = seatData.seat - 1;
        const { data: serverDeckData, error: serverDeckError } = await supabase
  .from('game_room_server_state')
  .select('deck')
  .eq('room_id', roomId)
  .single();

if (serverDeckError) throw serverDeckError;
console.log('ONLINE DECK CHECK:', {
  roomId,
  deckIsArray: Array.isArray(serverDeckData.deck),
  deckCount: serverDeckData.deck?.length
});


setOnlineDeckCount(
  Array.isArray(serverDeckData.deck) ? serverDeckData.deck.length : 0
);

        if (cancelled) return;

        setMyOnlineSeat(myIndex);
        setPlayers((previous) =>
  publicState.players.map((player: any, index: number) => ({
    ...player,
    cardCount:
      typeof player.cardCount === 'number'
        ? player.cardCount
        : index === myIndex
          ? privateState.hand.length
          : previous[index]?.cardCount ?? previous[index]?.hand?.length ?? 0,
    hand: index === myIndex
      ? privateState.hand
      : previous[index]?.hand || []
  }))
);

        setPile(publicState.pile || []);
        setPlayedHistory(publicState.playedHistory || []);
        setTurn(publicState.turn ?? 0);
        setDirection(publicState.direction ?? 1);
        setActiveSuit(publicState.activeSuit || '♠');
        setPickupTwo(publicState.pickupTwo || 0);
        setBlackJackPenalty(publicState.blackJackPenalty || 0);
        setFollowCard(publicState.followCard || null);
        setLastCardCalled(publicState.lastCardCalled ?? null);
        setChoosingSuit(
          publicState.pendingSuitChoice?.playerIndex === myIndex
        );

      } catch (error) {
        if (!cancelled) {
          console.error('Online sync error:', error);
        }
      }
    };

    syncOnlineGame();

    const interval = window.setInterval(syncOnlineGame, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [gameMode, started, roomId]);



  
async function callLastCard() {
  const humanIndex =
    gameMode === 'online'
      ? myOnlineSeat
      : gameMode === 'pass'
        ? turn
        : 0;

  if (
    winner ||
    choosingSuit ||
    players[humanIndex]?.hand.length !== 1 ||
    !lastCardGrace ||
    handoffCountdown > 0
  ) return;

  if (gameMode === 'online') {
    if (!roomId || onlineMoveLoading) return;

    setOnlineMoveLoading(true);

    try {
      const { error } = await supabase.rpc('call_online_last_card', {
        p_room_id: roomId
      });

      if (error) throw error;

      setLastCardCalled(humanIndex);
      setMessage('You called LAST CARD!');
    } catch (error) {
      setMessage(
        (error as { message?: string })?.message ||
        'Could not call Last Card.'
      );
    } finally {
      setOnlineMoveLoading(false);
    }

    return;
  }

  setLastCardCalled(humanIndex);
  setMessage('You called LAST CARD!');
}

  async function joinOnlineRoom() {
    setJoinRoomLoading(true);
    setRoomError('');
  
    try {
      let { data: { session } } = await supabase.auth.getSession();
  
      if (!session) {
        const { data, error } = await supabase.auth.signInAnonymously();
        if (error) throw error;
        session = data.session;
      }
  
      if (!session) {
        throw new Error('Could not create player identity.');
      }
  
      if (!joinRoomCode.trim()) {
        throw new Error('Please enter a room code.');
      }
  
      const { data, error } = await supabase.rpc('join_game_room', {
        p_room_code: joinRoomCode.trim().toUpperCase(),
        p_display_name: profileName.trim() || 'Player',
        p_avatar: profileAvatar
      });
  
      if (error) throw error;
      setRoomId(data.room_id);
      setRoomCode(data.room_code);
      setSetupStep('lobby');
      setMessage('Successfully joined the room!');
    } catch (error) {
      setRoomError(
        (error as { message?: string })?.message || 'Could not join room.'
      );
    } finally {
      setJoinRoomLoading(false);
    }
  }
async function createOnlineRoom() {
  setRoomLoading(true);
  setRoomError('');
  setRoomCode('');

  try {
    let { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      session = data.session;
    }

    if (!session) throw new Error('Could not create player identity.');

    const characters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from(
      { length: 4 },
      () => characters[Math.floor(Math.random() * characters.length)]
    ).join('');

    const { error } = await supabase.from('game_rooms').insert({
      room_code: code,
      host_user_id: session.user.id,
      status: 'waiting',
      max_players: playersCount,
      public_state: {
        rules,
        rulePreset,
        feltColor,
        tableStyle,
        playersCount
      }
    });

    if (error) throw error;

    const { data: room, error: roomLookupError } = await supabase
      .from('game_rooms')
      .select('id')
      .eq('room_code', code)
      .single();
    
    if (roomLookupError) throw roomLookupError;
    
    const { error: playerError } = await supabase
      .from('game_room_players')
      .insert({
        room_id: room.id,
        user_id: session.user.id,
        seat: 1,
        display_name: profileName.trim() || 'Player',
        avatar: profileAvatar
      });
    
      if (playerError) throw playerError;

      setRoomId(room.id);
      setRoomCode(code);
      setSetupStep('lobby');
  } catch (error) {
    setRoomError((error as { message?: string })?.message || 'Could not create room.');
  } finally {
    setRoomLoading(false);
  }
}

async function startGame() {
    const distinct = shuffle(playerColors.map((_, i) => i));
    setPlayerColorSelections(distinct.slice(0, playersCount));

    const selectionsWithProfile = playerColorSelections.slice();
    selectionsWithProfile[0] = profileColor;
    setPlayerColorSelections(selectionsWithProfile);

    const shuffled = shuffle(makeDeck());

    const aiNames = ['Ace Maverick','Ruby Riot','Captain Chaos','Nova Knight','Lucky Lou','Shadow Fox','Max Voltage','Daisy Danger','Turbo Tiger','Pixel Pete','Violet Viper','Joker Jack','Blaze','Rogue Raven','Finn Frost','Misty Moon'];
    const aiAvatars = ['🛡️','🧙','🥷','🐉','🤖','🦊','👑','🧝','🐺','👽','🧛','🐻','⚔️','🦄','🦖','⚡'];
    const shuffledAIColors = shuffle(playerColors.map((_, idx) => idx)).filter(idx => idx !== profileColor);
    const shuffledAINames = shuffle(aiNames);
    const shuffledAIAvatars = shuffle(aiAvatars);
    const shuffledPassNames = shuffle(aiNames);
    const newPlayers: Player[] = Array.from({ length: playersCount }, (_, i) => ({
      name: i === 0 ? `${clanTag.trim() ? `[${clanTag.trim().toUpperCase()}] ` : ''}${profileName.trim() || 'Player 1'}` : (gameMode === 'local' ? shuffledAINames[i - 1] : gameMode === 'pass' ? (passNameModes[i - 1] === 'random' ? shuffledPassNames[i - 1] : (passPlayerNames[i - 1]?.trim() || `Player ${i + 1}`)) : `Player ${i + 1}`),
      avatar: i === 0 ? profileAvatar : (gameMode === 'local' ? shuffledAIAvatars[i - 1] : ['🛡️','🧙','🥷','🐉','🦸','🧝','🤖','🦊','👑','⚡'][i % 10]),
      color: i === 0 ? playerColors[profileColor] : playerColors[gameMode === 'local' ? shuffledAIColors[i - 1] : (playerColorSelections[i] ?? i) % playerColors.length],
      sketch: i === 0 ? customSketch : null,
      hand: shuffled.slice(i * rules.startingCards, i * rules.startingCards + rules.startingCards),
    }));

    let remaining = shuffled.slice(playersCount * rules.startingCards);
    let startingCard: Card | undefined;

    while (remaining.length > 0) {
      const candidate = remaining.shift()!;
      if (!rules.firstCardEffects || !isTrickCard(candidate)) {
        startingCard = candidate;
        break;
      }
      remaining.push(candidate);
    }

    if (!startingCard) startingCard = remaining.shift()!;
    if (gameMode === 'online') {
      if (!roomId || roomPlayers.length !== playersCount) {
        setRoomError('The room is not ready. Make sure all players have joined.');
        return;
      }

      const seatedPlayers = [...roomPlayers].sort((a, b) => a.seat - b.seat);

      // Use the names and avatars chosen by the players in the lobby.
      seatedPlayers.forEach((roomPlayer) => {
        const playerIndex = roomPlayer.seat - 1;

        if (newPlayers[playerIndex]) {
          newPlayers[playerIndex] = {
            ...newPlayers[playerIndex],
            name: roomPlayer.display_name,
            avatar: roomPlayer.avatar || newPlayers[playerIndex].avatar
          };
        }
      });

      const privateStates: Record<string, { hand: Card[]; deck: Card[] }> = {};

      seatedPlayers.forEach((roomPlayer) => {
        privateStates[roomPlayer.user_id] = {
          hand: newPlayers[roomPlayer.seat - 1].hand,
          deck: remaining
        };
      });

      const publicPlayers = newPlayers.map(({ hand, ...player }) => player);

      const { error } = await supabase.rpc('start_online_game', {
        p_room_id: roomId,
        p_public_state: {
          rules: rules,
          rulePreset: rulePreset,
          feltColor: feltColor,
          tableStyle: tableStyle,
          players: publicPlayers,
          drawPileCount: remaining.length,
          pile: [startingCard],
          playedHistory: [{ card: startingCard, playerIndex: -1 }],
          turn: 0,
          direction: 1,
          activeSuit: startingCard.suit,
          pickupTwo: 0,
          blackJackPenalty: 0
        },
        p_private_states: privateStates
      });

      if (error) {
        setRoomError(error.message);
        return;
      }
    }

    setPlayers(newPlayers);
    setDeck(gameMode === 'online' ? [] : remaining);
    setPile([startingCard]);
    setPlayedHistory([{ card: startingCard, playerIndex: -1 }]);
    setHistoryModalOpen(false);
    setTurn(0);
    setHandoffCountdown(gameMode === 'pass' ? 3 : 0);
    setDirection(1);
    setActiveSuit(startingCard.suit);
    setChoosingSuit(false);
    setChosenSuit(null);
    setPickupTwo(0);
    setBlackJackPenalty(0);
    setDrawnCanPlay(false);
    setFollowCard(null);
    setWinner(null);
    recordedWinnerRef.current = null;
    setShowResults(false);
    setShowLeaderboards(false);
    setLastCardCalled(null);
    setLastCardGrace(false);
    setLastCardTimer(5);
    setMessage(`Game started! ${startingCard.rank}${startingCard.suit} is on the table.`);
    setPaused(false);
    setStarted(true);
  }

  function nextIndex(current: number, dir: number, count: number) {
    return (current + dir + count) % count;
  }

  function drawCards(
    updatedPlayers: Player[],
    updatedDeck: Card[],
    playerIndex: number,
    amount: number,
    sourcePile: Card[] = pile
  ): { deck: Card[]; pile: Card[]; drawn: number } {
    let newDeck = [...updatedDeck];
    let newPile = [...sourcePile];
    const hand = [...updatedPlayers[playerIndex].hand];
    let drawn = 0;

    for (let i = 0; i < amount; i++) {
      if (newDeck.length === 0) {
        // Recycle the played cards except the current top card, then immediately
        // remove them from the pile so they cannot be recycled a second time.
        const recyclable = newPile.slice(0, -1);
        if (recyclable.length === 0) break;
        const protectedTop = newPile[newPile.length - 1];
        newDeck = shuffle(recyclable);
        newPile = protectedTop ? [protectedTop] : [];
      }
      if (newDeck.length > 0) {
        hand.push(newDeck.shift()!);
        drawn++;
      }
    }

    updatedPlayers[playerIndex] = { ...updatedPlayers[playerIndex], hand };
    return { deck: newDeck, pile: newPile, drawn };
  }

  function aiChooseSuit(hand: Card[]): Suit {
    const counts: Record<Suit, number> = { '♠': 0, '♥': 0, '♦': 0, '♣': 0 };
    hand.forEach((card) => counts[card.suit]++);

    return suits.reduce(
      (best, suit) => counts[suit] > counts[best] ? suit : best,
      hand.length > 0 ? hand[0].suit : '♠'
    );
  }
  
async function playCard(cardIndex: number) {
  if (gameMode === 'online') {
    if (onlineMoveLoading || winner || choosingSuit || handoffCountdown > 0) return;

    if (turn !== myOnlineSeat) {
      setMessage("It's not your turn yet.");
      return;
    }

    if (!roomId) {
      setMessage('Online room not found.');
      return;
    }

    setOnlineMoveLoading(true);

    try {
      
const card = players[myOnlineSeat]?.hand[cardIndex];

if (!card) {
  throw new Error('Card not found in your hand.');
}

const needsJackSuit =
  (isBlackJack(card) && rules.blackJackPenalty > 0) ||
  (isRedJack(card) && rules.redJackEffect === 'both');

if (needsJackSuit) {
  const { error } = await supabase.rpc('play_online_jack', {
    p_room_id: roomId,
    p_card_index: cardIndex
  });

  if (error) throw error;

  setChoosingSuit(true);
  setChosenSuit(null);
  setMessage('Jack played! Choose a suit.');
} else {
  const { error } = await supabase.rpc('play_online_card', {
    p_room_id: roomId,
    p_card_index: cardIndex,
    p_chosen_suit: null
  });

  if (error) throw error;

  setMessage('Card played!');
}

    } catch (error) {
      setMessage(
        (error as { message?: string })?.message ||
        'Could not play that card.'
      );
    } finally {
      setOnlineMoveLoading(false);
    }

    return;
  }

  const humanIndex = gameMode === 'pass' ? turn : 0;

    if (!started || winner || (gameMode === 'local' && turn !== 0) || choosingSuit || handoffCountdown > 0) return;

    const card = players[humanIndex]?.hand[cardIndex];

    if (!card || !canPlay(card, {
      topCard,
      activeSuit,
      pickupTwo,
      blackJackPenalty,
      followCard,
    }, rules)) {
      setMessage('That card cannot be played right now.');
      return;
    }

    let newPlayers = players.map((p) => ({ ...p, hand: [...p.hand] }));
    let newDeck = [...deck];
    let newPile = [...pile, card];
    setPlayedHistory((history) => [...history, { card, playerIndex: humanIndex }]);
    newPlayers[humanIndex].hand.splice(cardIndex, 1);

    let newPickupTwo = pickupTwo;
    let newBJ = blackJackPenalty;
    let newFollow: Card | null = null;
    let newActiveSuit = card.suit;
    let newDirection = direction;
    let nextTurn = nextIndex(turn, direction, players.length);
    let newMessage = `${card.rank}${card.suit} played.`;
    let needsSuitChoice = false;

    if (card.rank === '2' && rules.twoPenalty > 0) {
      newPickupTwo += rules.twoPenalty;
      newMessage = `Two played! Pickup penalty is now ${newPickupTwo}.`;
    } else if (isBlackJack(card) && rules.blackJackPenalty > 0) {
      newBJ += rules.blackJackPenalty;
      needsSuitChoice = true;
      newMessage = `Black Jack! ${newBJ} cards are owed. Choose a suit!`;
    } else if (isRedJack(card) && rules.redJackEffect !== 'off') {
      if ((rules.redJackEffect === 'cancel' || rules.redJackEffect === 'both') && newBJ > 0) {
        newBJ = 0;
        needsSuitChoice = rules.redJackEffect === 'both';
        newMessage = needsSuitChoice ? 'Red Jack cancels the Black Jack penalty! Choose a suit.' : 'Red Jack cancels the Black Jack penalty!';
      } else {
        needsSuitChoice = rules.redJackEffect === 'both';
        newMessage = needsSuitChoice ? 'Red Jack! Choose a suit.' : 'Red Jack played.';
      }
    } else if (card.rank === '7' && rules.sevenEffect === 'skip') {
      nextTurn = nextIndex(turn, direction * 2, players.length);
      newMessage = 'Seven! The next player is skipped.';
    } else if (card.rank === '7' && rules.sevenEffect === 'draw2') {
      newPickupTwo += 2; newMessage = 'Seven! Next player must draw 2.';
    } else if (card.rank === '8' && rules.eightEffect === 'follow' || card.rank === 'Q' && rules.queenEffect === 'follow') {
      newFollow = card; nextTurn = humanIndex; newMessage = `${card.rank} requires a follow-up! Play again!`;
    } else if (card.rank === '8' && rules.eightEffect === 'skip' || card.rank === 'Q' && rules.queenEffect === 'skip') {
      nextTurn = nextIndex(turn, direction * 2, players.length); newMessage = `${card.rank} skips the next player.`;
    } else if (card.rank === '10' && rules.tenReverse && players.length > 2) {
      newDirection *= -1;
      nextTurn = nextIndex(turn, newDirection, players.length);
      newMessage = 'Ten! Direction reversed.';
    }

    if (newPickupTwo > 0 && card.rank !== '2') newPickupTwo = 0;
    if (newBJ > 0 && isRedJack(card) && (rules.redJackEffect === 'cancel' || rules.redJackEffect === 'both')) newBJ = 0;

    setLastCardCalled(null);
    const graceStarted = newPlayers[humanIndex].hand.length === 1 && !newFollow;
    setLastCardGrace(graceStarted);
    setLastCardTimer(graceStarted ? 5 : 0);

    if (newPlayers[humanIndex].hand.length === 0) {
      if (!rules.allowFinishOnTrick && isTrickCard(card)) {
        const replacementDraw = drawCards(newPlayers, newDeck, humanIndex, 1, newPile);
        setPlayers(newPlayers);
        setPile(replacementDraw.pile);
        setDeck(replacementDraw.deck);
        setPickupTwo(0);
        setBlackJackPenalty(0);
        setFollowCard(null);
        setLastCardCalled(null);
        setLastCardGrace(false);
        setLastCardTimer(0);
        setDrawnCanPlay(false);
        setTurn(nextIndex(humanIndex, direction, players.length));
        setMessage(`You cannot win on a trick card. You picked up 1 card from the draw pile. Next player's turn.`);
        return;
      }

      const directFollowUpWin =
        !!followCard &&
        players[humanIndex].hand.length === 1 &&
        (card.rank === followCard.rank || card.suit === followCard.suit);

      const missedLastCard = lastCardCalled !== humanIndex && !directFollowUpWin;

      if (missedLastCard) {
        if (rules.lastCardPenalty === -1) newPlayers[humanIndex].hand = [...pile]; else if (rules.lastCardPenalty > 0) { const penaltyDraw = drawCards(newPlayers, newDeck, humanIndex, rules.lastCardPenalty); newDeck = penaltyDraw.deck; }
        setPlayers(newPlayers);
        setPile([card]);
        setDeck(newDeck);
        setPickupTwo(0);
        setBlackJackPenalty(0);
        setFollowCard(null);
        setLastCardCalled(null);
        setLastCardGrace(false);
        setLastCardTimer(0);
        setTurn(nextIndex(humanIndex, direction, players.length));
        setMessage(rules.lastCardPenalty === -1 ? `You forgot LAST CARD and picked up the middle pile (${pile.length} cards).` : `You forgot LAST CARD and received a ${rules.lastCardPenalty}-card penalty.`);
        return;
      }

      setMessage('You won!');
      setWinner('You');
      setPlayers(newPlayers);
      setPile(newPile);
      setDeck(newDeck);
      return;
    }

    setPlayers(newPlayers);
    setDeck(newDeck);
    setPile(newPile);
    setPickupTwo(newPickupTwo);
    setBlackJackPenalty(newBJ);
    setFollowCard(newFollow);
    setDirection(newDirection);

    if (rules.wildRank !== 'off' && card.rank === rules.wildRank) needsSuitChoice = true;

    if (needsSuitChoice) {
      setChoosingSuit(true);
      setChosenSuit(null);
      setTurn(humanIndex);
    } else {
      setActiveSuit(newActiveSuit);
      setTurn(nextTurn);
    }

    setMessage(newMessage);
  }

  async function selectSuit(suit: Suit) {
    if (!choosingSuit) return;
  
    if (gameMode === 'online' && roomId) {
      try {
        const { error } = await supabase.rpc('choose_online_suit', {
          p_room_id: roomId,
          p_chosen_suit: suit
        });
  
        if (error) throw error;
  
        setActiveSuit(suit);
        setChoosingSuit(false);
        setChosenSuit(suit);
        
      } catch (error) {
        setMessage(
          (error as { message?: string })?.message ||
          'Could not change suit.'
        );
      }
  
      return;
    }
  
    setActiveSuit(suit);
    setChoosingSuit(false);
    setChosenSuit(suit);
  
    const nextTurn = nextIndex(turn, direction, players.length);
    setTurn(nextTurn);
    setMessage(`Suit changed to ${suit}!`);
  }

  async function drawOne() {
    const humanIndex = gameMode === 'pass' ? turn : 0;
    if (!started || winner || (gameMode === 'local' && turn !== 0) || choosingSuit || handoffCountdown > 0) return;
    if (gameMode === 'online') {
      if (!roomId) {
        setMessage('Online room not found.');
        return;
      }
    
      setOnlineMoveLoading(true);
    
      try {
        const { error } = await supabase.rpc('draw_online_card', {
          p_room_id: roomId
        });
    
        if (error) throw error;
    
        setMessage('You picked up your cards.');
      } catch (error) {
        setMessage(
          (error as { message?: string })?.message || 'Could not draw cards.'
        );
      } finally {
        setOnlineMoveLoading(false);
      }
    
      return;
    }

    let newPlayers = players.map((p) => ({ ...p, hand: [...p.hand] }));
    let newDeck = [...deck];

    let amount = 1;
    if (pickupTwo > 0) amount = pickupTwo;
    if (blackJackPenalty > 0) amount = blackJackPenalty;

    const drawResult = drawCards(newPlayers, newDeck, humanIndex, amount);
    newDeck = drawResult.deck;

    setPlayers(newPlayers);
    setDeck(newDeck);
    setPile(drawResult.pile);
    setPickupTwo(0);
    setBlackJackPenalty(0);
    setFollowCard(null);
    setDrawnCanPlay(rules.playAfterDraw && amount === 1);
    setTurn(rules.playAfterDraw && amount === 1 ? humanIndex : nextIndex(humanIndex, direction, players.length));
    setMessage(`You picked up ${amount} card${amount === 1 ? '' : 's'}.`);
  }

  function aiTurn() {
    if (!started || paused || winner || turn === 0 || choosingSuit) return;

    let newPlayers = players.map((p) => ({ ...p, hand: [...p.hand] }));
    let newDeck = [...deck];
    let player = newPlayers[turn];

    const game = { topCard, activeSuit, pickupTwo, blackJackPenalty, followCard };

    const legal = player.hand
      .map((card, index) => ({ card, index }))
      .filter(({ card }) => canPlay(card, game, rules));

    let chosen: { card: Card; index: number } | undefined;
    if (aiDifficulty === 'easy') {
      chosen = legal[Math.floor(Math.random() * legal.length)];
    } else if (aiDifficulty === 'hard') {
      const scored = legal.map((candidate) => {
        const card = candidate.card;
        let score = 0;
        // Hard AI favors shedding high-impact cards, but avoids wasting them when unnecessary.
        if (card.rank === '2' && rules.twoPenalty > 0) score += pickupTwo > 0 ? 12 : 5;
        if (isBlackJack(card) && rules.blackJackPenalty > 0) score += blackJackPenalty > 0 ? 16 : 7;
        if (isRedJack(card) && rules.redJackEffect !== 'off') score += blackJackPenalty > 0 ? 20 : 4;
        if (card.rank === '7') score += 5;
        if (card.rank === '8' || card.rank === 'Q') score += 4;
        if (card.rank === '10') score += 3;
        if (card.rank === 'A') score += 2;
        // Prefer the suit the AI holds most of, helping it retain playable cards.
        score += player.hand.filter((held) => held.suit === card.suit).length * 2;
        // When possible, avoid using a trick card as the final card unless it is advantageous.
        if (player.hand.length > 1 && isTrickCard(card)) score -= 2;
        if (player.hand.length === 2) score += 1;
        return { ...candidate, score };
      }).sort((a, b) => b.score - a.score);
      chosen = scored[0];
    } else {
      chosen = legal.find(({ card }) => player.hand.length > 1 || !isTrickCard(card)) || legal[0];
    }

    if (!chosen) {
      let amount = 1;
      if (pickupTwo > 0) amount = pickupTwo;
      if (blackJackPenalty > 0) amount = blackJackPenalty;

      const drawResult = drawCards(newPlayers, newDeck, turn, amount);
      newDeck = drawResult.deck;

      setPlayers(newPlayers);
      setDeck(newDeck);
      setPile(drawResult.pile);
      setPickupTwo(0);
      setBlackJackPenalty(0);
      setFollowCard(null);
      setTurn(nextIndex(turn, direction, players.length));
      setMessage(`${player.name} picked up ${amount} card${amount === 1 ? '' : 's'}.`);
      return;
    }

    const card = chosen.card;
    newPlayers[turn].hand.splice(chosen.index, 1);
    const newPile = [...pile, card];
    setPlayedHistory((history) => [...history, { card, playerIndex: turn }]);

    let newPickupTwo = pickupTwo;
    let newBJ = blackJackPenalty;
    let newFollow: Card | null = null;
    let newDirection = direction;
    let nextTurn = nextIndex(turn, direction, players.length);
    let newMessage = `${player.name} played ${card.rank}${card.suit}.`;
    let newActiveSuit = card.suit;

    if (card.rank === '2' && rules.twoPenalty > 0) {
      newPickupTwo += rules.twoPenalty;
      newMessage = `${player.name} played a 2. Pickup penalty: ${newPickupTwo}.`;
    } else if (isBlackJack(card) && rules.blackJackPenalty > 0) {
      newBJ += rules.blackJackPenalty;
      newActiveSuit = aiChooseSuit(newPlayers[turn].hand);
      newMessage = `${player.name} played a Black Jack! ${newBJ} cards owed. Suit changed to ${newActiveSuit}.`;
    } else if (isRedJack(card) && rules.redJackEffect !== 'off') {
      if ((rules.redJackEffect === 'cancel' || rules.redJackEffect === 'both') && newBJ > 0) {
        newBJ = 0;
        if (rules.redJackEffect === 'both') newActiveSuit = aiChooseSuit(newPlayers[turn].hand);
        newMessage = `${player.name} cancelled the Black Jack penalty and chose ${newActiveSuit}!`;
      } else {
        if (rules.redJackEffect === 'both') newActiveSuit = aiChooseSuit(newPlayers[turn].hand);
        newMessage = `${player.name} played a Red Jack! Suit changed to ${newActiveSuit}.`;
      }
    } else if (card.rank === '7' && rules.sevenEffect === 'skip') {
      nextTurn = nextIndex(turn, direction * 2, players.length); newMessage = `${player.name} skipped the next player!`;
    } else if (card.rank === '7' && rules.sevenEffect === 'draw2') {
      newPickupTwo += 2; newMessage = `${player.name} played a 7. Next player draws 2.`;
    } else if (card.rank === '8' && rules.eightEffect === 'follow' || card.rank === 'Q' && rules.queenEffect === 'follow') {
      newFollow = card; nextTurn = turn; newMessage = `${player.name} must follow their ${card.rank}!`;
    } else if (card.rank === '8' && rules.eightEffect === 'skip' || card.rank === 'Q' && rules.queenEffect === 'skip') {
      nextTurn = nextIndex(turn, direction * 2, players.length); newMessage = `${player.name} skipped the next player!`;
    } else if (card.rank === '10' && rules.tenReverse && players.length > 2) {
      newDirection *= -1;
      nextTurn = nextIndex(turn, newDirection, players.length);
      newMessage = `${player.name} reversed direction!`;
    }

    if (newPickupTwo > 0 && card.rank !== '2') newPickupTwo = 0;
    if (newBJ > 0 && isRedJack(card) && (rules.redJackEffect === 'cancel' || rules.redJackEffect === 'both')) newBJ = 0;

    if (newPlayers[turn].hand.length === 1) {
      // AI usually remembers LAST CARD. Easy forgets occasionally; Medium only very rarely; Hard never forgets.
      const forgetChance = aiDifficulty === 'easy' ? 0.20 : aiDifficulty === 'medium' ? 0.03 : 0;
      const forgotToCall = Math.random() < forgetChance;
      setLastCardCalled(forgotToCall ? null : turn);
      if (!forgotToCall) newMessage += ' 📢 LAST CARD!';
      else newMessage += ' (forgot to call LAST CARD)';
    } else if (newPlayers[turn].hand.length !== 0) {
      setLastCardCalled(null);
    }

    if (newPlayers[turn].hand.length === 0) {
      // A final trick card is not a win attempt: draw one card only, then pass the turn.
      // Do not apply the missed-LAST-CARD penalty for this play.
      if (!rules.allowFinishOnTrick && isTrickCard(card)) {
        const replacementDraw = drawCards(newPlayers, newDeck, turn, 1, newPile);
        setPlayers(newPlayers);
        setPile(replacementDraw.pile);
        setDeck(replacementDraw.deck);
        setPickupTwo(0);
        setBlackJackPenalty(0);
        setFollowCard(null);
        setLastCardCalled(null);
        setTurn(nextIndex(turn, direction, players.length));
        setMessage(`${player.name} cannot win on a trick card, so they picked up 1 card from the draw pile. Next player's turn.`);
        return;
      }
      if (lastCardCalled !== turn && aiDifficulty !== 'hard') {
        if (rules.lastCardPenalty === -1) newPlayers[turn].hand = [...pile]; else if (rules.lastCardPenalty > 0) { const penaltyDraw = drawCards(newPlayers, newDeck, turn, rules.lastCardPenalty); newDeck = penaltyDraw.deck; }
        setPlayers(newPlayers);
        setPile([card]);
        setDeck(newDeck);
        setPickupTwo(0);
        setBlackJackPenalty(0);
        setFollowCard(null);
        setLastCardCalled(null);
        setTurn(nextIndex(turn, direction, players.length));
        setMessage(rules.lastCardPenalty === -1 ? `${player.name} forgot LAST CARD and picked up the middle pile (${pile.length} cards)!` : `${player.name} forgot LAST CARD and received a ${rules.lastCardPenalty}-card penalty!`);
        return;
      }
      setWinner(player.name);
    }

    setPlayers(newPlayers);
    setDeck(newDeck);
    setPile(newPile);
    setPickupTwo(newPickupTwo);
    setBlackJackPenalty(newBJ);
    setFollowCard(newFollow);
    setActiveSuit(newActiveSuit);
    setDirection(newDirection);
    setTurn(nextTurn);
    setMessage(newMessage);
  }
  useEffect(() => {
    try { const raw = localStorage.getItem('britishBlackjackSavedRules'); if (raw) setSavedRulePresets(JSON.parse(raw)); } catch { /* ignore invalid saved settings */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem('britishBlackjackSavedRules', JSON.stringify(savedRulePresets)); } catch { /* storage may be unavailable */ }
  }, [savedRulePresets]);
  function chooseRulePreset(name: string) {
    setRulePreset(name);
    if (PRESETS[name]) setRules({ ...PRESETS[name] });
    else { const saved = savedRulePresets.find(item => item.name === name); if (saved) setRules({ ...saved.rules }); }
  }
  function saveCurrentRules() {
    const name = presetName.trim(); if (!name) return;
    setSavedRulePresets(prev => [...prev.filter(item => item.name.toLowerCase() !== name.toLowerCase()), { name, rules: { ...rules } }]);
    setRulePreset(name); setMessage(`Saved rule preset: ${name}`);
  }
  function deleteSavedRules(name: string) {
    setSavedRulePresets(prev => prev.filter(item => item.name !== name));
    if (rulePreset === name) chooseRulePreset('British Blackjack Classic');
  }

  useEffect(() => {
    if (
      !lastCardGrace ||
      lastCardCalled === (
        gameMode === 'online'
          ? myOnlineSeat
          : gameMode === 'pass'
            ? turn
            : 0
      )
    ) return;
    const timer = setInterval(() => {
      setLastCardTimer((remaining) => {
        if (remaining <= 1) {
          setLastCardGrace(false);
          clearInterval(timer);
          return 0;
        }
        return remaining - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lastCardGrace, lastCardCalled, gameMode, turn, myOnlineSeat]);

  useEffect(() => {
    if (gameMode === 'local' && started && !paused && turn !== 0 && !winner && !choosingSuit) {
      const delay = aiSpeed === 'fast' ? 3000 : 5000 + Math.floor(Math.random() * 3001);
      const timer = setTimeout(() => aiTurn(), delay);
      return () => clearTimeout(timer);
    }
  }, [turn, started, paused, aiSpeed, aiDifficulty, winner, pile, players, choosingSuit, gameMode]);

  useEffect(() => {
    if (!started || paused || gameMode !== 'pass' || handoffCountdown <= 0) return;
    const timer = setTimeout(() => setHandoffCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [handoffCountdown, started, paused, gameMode]);

  useEffect(() => {
    if (!started || gameMode !== 'pass') return;
    setHandoffCountdown(3);
  }, [turn, started, gameMode]);

  const panelStyle: React.CSSProperties = {
    background: '#172554',
    padding: 20,
    borderRadius: 16,
    color: 'white',
    margin: '12px 0',
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'radial-gradient(circle at top, #14532d 0%, #052e16 55%, #020617 100%)',
        color: 'white',
        padding: 20,
        fontFamily: 'Arial, sans-serif',
        textAlign: 'center',
      }}
    >
      {!started && (
        <div style={{ maxWidth: 720, margin: '40px auto', padding: '34px 24px', borderRadius: 28, border: '1px solid rgba(251,191,36,.45)', background: 'linear-gradient(145deg, rgba(6,78,59,.96), rgba(2,6,23,.96))', boxShadow: '0 25px 70px rgba(0,0,0,.45)' }}>
          <div style={{ fontSize: 58, marginBottom: 8 }}>♠ <span style={{ color: '#fbbf24' }}>♥</span></div>
          <h1 style={{ fontSize: 44, letterSpacing: 2, margin: '0 0 8px', color: '#fbbf24', textShadow: '0 3px 16px rgba(251,191,36,.25)' }}>BRITISH BLACKJACK</h1>
          <div style={{ color: '#d1fae5', letterSpacing: 4, fontSize: 13, marginBottom: 26 }}>A CLASSIC CARD GAME • VERSION 1</div>

          {!showHowToPlay ? (
            <div>
              {setupStep === 'home' && (
                <div style={{ padding: '12px 0 6px' }}>
                  <h2 style={{ color: '#fbbf24', fontSize: 28 }}>Welcome to the Table</h2>
                  <p style={{ color: '#cbd5e1' }}>Ready to play British Blackjack?</p>
                  <button onClick={() => setSetupStep('mode')} style={{ width: 'min(100%,380px)', padding: 18, margin: '18px auto', borderRadius: 16, border: 'none', background: 'linear-gradient(90deg,#f59e0b,#fbbf24)', color: '#111827', fontSize: 22, fontWeight: 900, cursor: 'pointer' }}>▶ START</button>
                  <button onClick={() => setShowHowToPlay(true)} style={{ display: 'block', margin: '10px auto', padding: '13px 26px', borderRadius: 14, border: '1px solid rgba(255,255,255,.25)', background: 'rgba(15,23,42,.7)', color: 'white', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>HOW TO PLAY</button>
                </div>
              )}

              {setupStep === 'customize' && (
                <div style={{maxWidth:600,margin:'0 auto',padding:18,background:'rgba(15,23,42,.75)',border:'1px solid rgba(251,191,36,.4)',borderRadius:20}}>
                  <h2 style={{color:'#fbbf24'}}>🎨 Customize Your Player</h2>
                  <div style={{display:'flex',gap:10,justifyContent:'center',marginBottom:18}}>
                    <button onClick={()=>setCustomizeTab('characters')} style={{padding:12,borderRadius:12,border:customizeTab==='characters'?'2px solid #fbbf24':'1px solid white',background:customizeTab==='characters'?'#854d0e':'#0f172a',color:'white',fontWeight:800}}>Characters & Profile</button>
                    <button onClick={()=>setCustomizeTab('sketch')} style={{padding:12,borderRadius:12,border:customizeTab==='sketch'?'2px solid #fbbf24':'1px solid white',background:customizeTab==='sketch'?'#854d0e':'#0f172a',color:'white',fontWeight:800}}>✏️ Draw Avatar</button>
                  </div>
                  {customizeTab==='characters' ? (
                    <div>
                      <div style={{fontSize:72,margin:'12px 0'}}>{profileAvatar}</div>
                      <div style={{display:'grid',gridTemplateColumns:'repeat(5,minmax(48px,1fr))',gap:10,margin:'14px 0'}}>
                        {['🦸','🧙','🥷','🐉','🤖','🦊','👑','🧝','🐺','👽','🧛','🐻','⚔️','🦄','🦖'].map((av)=> <button key={av} onClick={()=>{setProfileAvatar(av);setCustomSketch(null);}} style={{fontSize:32,padding:10,borderRadius:12,border:profileAvatar===av&&!customSketch?'2px solid #fbbf24':'1px solid rgba(255,255,255,.2)',background:profileAvatar===av&&!customSketch?'#854d0e':'#1e293b',cursor:'pointer'}}>{av}</button>)}
                      </div>
                      <label style={{display:'block',textAlign:'left',margin:'12px 0 6px',color:'#fbbf24',fontWeight:800}}>Player Name</label>
                      <input value={profileName} maxLength={18} onChange={(e)=>setProfileName(e.target.value)} placeholder="Enter your player name" style={{width:'100%',boxSizing:'border-box',padding:12,borderRadius:10,fontSize:16}}/>
                      <label style={{display:'block',textAlign:'left',margin:'12px 0 6px',color:'#fbbf24',fontWeight:800}}>Clan Tag (up to 4 characters)</label>
                      <input value={clanTag} maxLength={4} onChange={(e)=>setClanTag(e.target.value.replace(/[^a-zA-Z0-9]/g,'').slice(0,4).toUpperCase())} placeholder="ACE" style={{width:'100%',boxSizing:'border-box',padding:12,borderRadius:10,fontSize:16}}/>
                      <div style={{marginTop:14,fontWeight:800}}>Preview: <span style={{color:playerColors[profileColor]}}>{clanTag.trim()?`[${clanTag.trim().toUpperCase()}] `:''}{profileName.trim()||'Player 1'}</span></div>
                      <h3 style={{color:'#fbbf24',margin:'20px 0 10px'}}>Choose Player Color</h3>
                      <div style={{display:'flex',justifyContent:'center',gap:10,flexWrap:'wrap'}}>
                        {playerColors.map((color,i)=><button key={color} title={`Color ${i+1}`} onClick={()=>setProfileColor(i)} style={{width:38,height:38,borderRadius:'50%',background:color,border:profileColor===i?'3px solid white':'2px solid rgba(255,255,255,.3)',boxShadow:profileColor===i?'0 0 0 3px #fbbf24':'none',cursor:'pointer'}}/>)}
                      </div>
                      {customSketch && <p style={{color:'#86efac'}}>Your sketch is saved for this session. You can return to Draw Avatar to update it.</p>}
                    </div>
                  ) : (
                    <SketchAvatarPad onSave={(data)=>{setCustomSketch(data);setProfileAvatar('✏️');}} savedSketch={customSketch}/>
                  )}
                  <button onClick={()=>setSetupStep('mode')} style={{padding:14,marginTop:20,borderRadius:12,border:'none',background:'#fbbf24',color:'#111827',fontWeight:900,cursor:'pointer'}}>✓ SAVE & BACK TO MENU</button>
                </div>
              )}

              {setupStep === 'mode' && (
                <div>
                  <div style={{display:'flex',alignItems:'center',justifyContent:'center',gap:14,flexWrap:'wrap',maxWidth:440,margin:'10px auto 22px',padding:16,borderRadius:18,border:`2px solid ${playerColors[profileColor]}`,background:'rgba(15,23,42,.8)'}}>
                    <div style={{width:72,height:72,borderRadius:'50%',background:playerColors[profileColor],display:'flex',alignItems:'center',justifyContent:'center',fontSize:46,border:'3px solid rgba(255,255,255,.8)',overflow:'hidden',flexShrink:0}}>{customSketch ? <img src={customSketch} alt="Your avatar sketch" style={{width:'100%',height:'100%',objectFit:'cover'}}/> : profileAvatar}</div>
                    <div style={{textAlign:'left',minWidth:120}}><div style={{fontSize:18,fontWeight:900,color:playerColors[profileColor]}}>{clanTag.trim()?`[${clanTag.trim().toUpperCase()}] `:''}{profileName.trim()||'Player 1'}</div></div>
                    <button onClick={()=>{setCustomizeTab('characters');setSetupStep('customize');}} style={{padding:'10px 14px',borderRadius:12,border:'1px solid rgba(251,191,36,.7)',background:'rgba(15,23,42,.9)',color:'#fbbf24',fontWeight:800,cursor:'pointer'}}>✏️ EDIT</button>
                  </div>
                  <h2 style={{ color: '#fbbf24' }}>Choose Game Mode</h2>
                  <p style={{ color: '#cbd5e1' }}>How would you like to play?</p>
                  {[{id:'local',title:'🎮 LOCAL PLAY',desc:'Play against AI opponents on this device.'},{id:'pass',title:'🤝 PASS & PLAY',desc:'Take turns sharing one device.'},{id:'online',title:'🌐 ONLINE MULTIPLAYER',desc:'Play with friends on separate devices. Online rooms require a server and are not yet connected.'}].map(mode => (
                    <button key={mode.id} onClick={() => setGameMode(mode.id as 'local'|'pass'|'online')} style={{ display:'block', width:'min(100%,480px)', margin:'12px auto', padding:18, borderRadius:16, border: gameMode===mode.id?'2px solid #fbbf24':'1px solid rgba(255,255,255,.2)', background:gameMode===mode.id?'#854d0e':'rgba(15,23,42,.8)', color:'white', textAlign:'left', cursor:'pointer' }}>
                      <strong style={{fontSize:18}}>{mode.title}</strong><div style={{fontSize:13,color:'#cbd5e1',marginTop:6}}>{mode.desc}</div>
                    </button>
                  ))}



                  <button onClick={() => setShowLeaderboards(true)} style={{ display:'block', width:'min(100%,360px)', margin:'8px auto', padding:'10px 14px', borderRadius:12, border:'1px solid #60a5fa', background:'linear-gradient(145deg,#1d4ed8,#1e40af)', color:'white', textAlign:'center', cursor:'pointer', boxShadow:'0 4px 12px rgba(0,0,0,.18)' }}>
                    <strong style={{fontSize:15}}>🏆 LEADERBOARDS</strong>
                  </button>
                  {showLeaderboards && (
                    <div style={{ position:'fixed', inset:0, zIndex:1600, background:'rgba(2,6,23,.97)', display:'flex', alignItems:'center', justifyContent:'center', padding:16, overflowY:'auto' }}>
                      <div style={{ width:'min(100%,650px)', maxHeight:'94vh', overflowY:'auto', background:'linear-gradient(145deg,#064e3b,#020617)', border:'2px solid #fbbf24', borderRadius:24, padding:22, color:'white' }}>
                        <h1 style={{ color:'#fbbf24', textAlign:'center', marginTop:0 }}>🏆 LEADERBOARDS</h1>
                        <p style={{ textAlign:'center', color:'#cbd5e1', fontSize:13 }}>Ranked by wins · Saved locally on this device</p>
                        <div style={{ display:'flex', gap:8, flexWrap:'wrap', marginBottom:14 }}>
                          <select value={leaderboardPlayerCount} onChange={e=>setLeaderboardPlayerCount(e.target.value)} style={{ flex:1, minWidth:130, padding:10, borderRadius:9 }}><option value="all">All player counts</option>{[2,3,4,5].map(n=><option key={n} value={String(n)}>{n} players</option>)}</select>
                          <select value={leaderboardDifficulty} onChange={e=>setLeaderboardDifficulty(e.target.value)} style={{ flex:1, minWidth:130, padding:10, borderRadius:9 }}><option value="all">All AI difficulties</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
                        </div>
                        {Object.values(statsStore).sort((a,b)=>{ const aa=leaderboardPlayerCount!=='all'&&leaderboardDifficulty!=='all'?(a.byPlayerCountAndDifficulty[`${leaderboardPlayerCount}-${leaderboardDifficulty}`]||emptyBucket()):leaderboardDifficulty!=='all'?(a.byDifficulty[leaderboardDifficulty]||emptyBucket()):leaderboardPlayerCount!=='all'?(a.byPlayerCount[leaderboardPlayerCount]||emptyBucket()):a.overall; const bb=leaderboardPlayerCount!=='all'&&leaderboardDifficulty!=='all'?(b.byPlayerCountAndDifficulty[`${leaderboardPlayerCount}-${leaderboardDifficulty}`]||emptyBucket()):leaderboardDifficulty!=='all'?(b.byDifficulty[leaderboardDifficulty]||emptyBucket()):leaderboardPlayerCount!=='all'?(b.byPlayerCount[leaderboardPlayerCount]||emptyBucket()):b.overall; return bb.wins-aa.wins||(bb.games?bb.wins/bb.games:0)-(aa.games?aa.wins/aa.games:0); }).map((record,index)=>{ const bucket=leaderboardPlayerCount!=='all'&&leaderboardDifficulty!=='all'?(record.byPlayerCountAndDifficulty[`${leaderboardPlayerCount}-${leaderboardDifficulty}`]||emptyBucket()):leaderboardDifficulty!=='all'?(record.byDifficulty[leaderboardDifficulty]||emptyBucket()):leaderboardPlayerCount!=='all'?(record.byPlayerCount[leaderboardPlayerCount]||emptyBucket()):record.overall; return <div key={record.playerName} style={{ display:'flex', justifyContent:'space-between', gap:10, padding:12, margin:'7px 0', borderRadius:10, background:'rgba(15,23,42,.8)' }}><strong>{index+1}. {record.playerName}</strong><span>{bucket.wins} wins · {bucket.games?Math.round(bucket.wins/bucket.games*100):0}%</span></div>; })}
                        {Object.keys(statsStore).length===0 && <p style={{ textAlign:'center', color:'#cbd5e1' }}>No completed games yet. Finish a game to appear here.</p>}
                        <button onClick={()=>setShowLeaderboards(false)} style={{ display:'block', width:'100%', padding:14, marginTop:18, border:0, borderRadius:12, background:'#fbbf24', color:'#111827', fontWeight:900, cursor:'pointer' }}>← BACK TO GAME MODES</button>
                      </div>
                    </div>
                  )}
                  <button onClick={() => setSetupStep('home')} style={{padding:12,marginTop:10,borderRadius:12,background:'transparent',color:'white',border:'1px solid rgba(255,255,255,.3)',cursor:'pointer'}}>← BACK</button>
                  <button onClick={() => setSetupStep(gameMode === 'online' ? 'online' : 'players')} style={{padding:14,margin:8,borderRadius:12,border:'none',background:'#fbbf24',color:'#111827',fontWeight:900,cursor:'pointer'}}>NEXT →</button>
                </div>
              )}
{setupStep === 'online' && (
  <div style={{
    maxWidth:600,
    margin:'0 auto',
    padding:24,
    borderRadius:24,
    background:'linear-gradient(145deg,#052e2b,#064e3b,#022c22)',
    border:'2px solid #fbbf24',
    color:'white',
    textAlign:'center'
  }}>
    <h1 style={{color:'#fbbf24',fontSize:30}}>
      🌐 ONLINE MULTIPLAYER
    </h1>

    <p style={{color:'#d1fae5'}}>
      Choose how you want to play.
    </p>

    <button
      onClick={() => {
        setGameMode('online');
        setSetupStep('players');
      }}
      style={{
        display:'block',
        width:'100%',
        padding:18,
        margin:'14px 0',
        border:0,
        borderRadius:14,
        background:'#fbbf24',
        color:'#111827',
        fontWeight:900,
        fontSize:17,
        cursor:'pointer'
      }}
    >
      ➕ CREATE PRIVATE ROOM
    </button>

    <div style={{
  margin:'14px 0',
  padding:16,
  border:'1px solid #fbbf24',
  borderRadius:14,
  background:'rgba(15,23,42,.8)'
}}>
  <input
    type="text"
    value={joinRoomCode}
    onChange={(e) => setJoinRoomCode(e.target.value.toUpperCase().slice(0,4))}
    placeholder="ENTER 4-CHARACTER ROOM CODE"
    maxLength={4}
    style={{
      width:'100%',
      boxSizing:'border-box',
      padding:15,
      borderRadius:10,
      border:'1px solid #fbbf24',
      textAlign:'center',
      fontSize:20,
      fontWeight:900,
      letterSpacing:5,
      textTransform:'uppercase'
    }}
  />

  <button
    onClick={joinOnlineRoom}
    disabled={joinRoomLoading}
    style={{
      width:'100%',
      padding:16,
      marginTop:12,
      border:0,
      borderRadius:12,
      background:'#fbbf24',
      color:'#111827',
      fontWeight:900,
      fontSize:17,
      cursor:'pointer'
    }}
  >
    {joinRoomLoading ? 'JOINING ROOM...' : '🔑 JOIN PRIVATE ROOM'}
  </button>

  {roomError && (
    <p style={{color:'#f87171'}}>{roomError}</p>
  )}
</div>

    <button
      onClick={() => setMessage('ONLINE MATCHMAKING COMING NEXT!')}
      style={{
        display:'block',
        width:'100%',
        padding:18,
        margin:'14px 0',
        border:'1px solid #fbbf24',
        borderRadius:14,
        background:'#14532d',
        color:'white',
        fontWeight:900,
        fontSize:17,
        cursor:'pointer'
      }}
    >
      🌍 FIND PLAYERS ONLINE
    </button>

    <button
      onClick={() => setSetupStep('mode')}
      style={{
        padding:12,
        marginTop:12,
        borderRadius:12,
        background:'transparent',
        color:'white',
        border:'1px solid rgba(255,255,255,.3)',
        cursor:'pointer'
      }}
    >
      ← BACK
    </button>
  </div>
)}
{setupStep === 'lobby' && (
  <div style={{
    maxWidth:600,
    margin:'0 auto',
    padding:28,
    borderRadius:24,
    background:'linear-gradient(145deg,#052e2b,#064e3b,#022c22)',
    border:'2px solid #fbbf24',
    color:'white',
    textAlign:'center'
  }}>
    <h1 style={{color:'#fbbf24',fontSize:30}}>
      🌐 PRIVATE GAME LOBBY
    </h1>

    <p style={{color:'#d1fae5',fontSize:16}}>
      Your room has been created!
    </p>

    <div style={{
      margin:'24px 0',
      padding:22,
      borderRadius:16,
      background:'rgba(15,23,42,.8)',
      border:'1px solid #fbbf24'
    }}>
      <p style={{color:'#cbd5e1',marginBottom:8}}>
        SHARE THIS ROOM CODE WITH YOUR FRIENDS
      </p>

      <div style={{
        color:'#fbbf24',
        fontSize:42,
        fontWeight:900,
        letterSpacing:8
      }}>
        {roomCode}
      </div>
    </div>

    <h3 style={{color:'#fbbf24'}}>
  Players Joined: {roomPlayers.length} / {playersCount}
</h3>

<div style={{
  display:'grid',
  gap:10,
  margin:'16px 0'
}}>
  {roomPlayers.map(player => (
    <div
      key={player.seat}
      style={{
        padding:12,
        borderRadius:12,
        background:'rgba(15,23,42,.8)',
        border:'1px solid #fbbf24',
        display:'flex',
        alignItems:'center',
        gap:12
      }}
    >
      <span style={{fontSize:26}}>
        {player.avatar || '🦸'}
      </span>

      <span style={{color:'white'}}>
        Player {player.seat}: {player.display_name}
      </span>

      {player.seat === 1 && (
        <span style={{color:'#fbbf24',marginLeft:'auto'}}>
          HOST
        </span>
      )}
    </div>
  ))}
</div>

<p style={{color:'#d1fae5'}}>
  {roomPlayers.length < playersCount
    ? `Waiting for ${playersCount - roomPlayers.length} more player${playersCount - roomPlayers.length === 1 ? '' : 's'}...`
    : 'All players are here! Ready to start.'}
</p>
{roomPlayers.length === playersCount && (
      <button
        onClick={startGame}
        style={{
          display: 'block',
          width: '100%',
          padding: 18,
          marginTop: 20,
          borderRadius: 14,
          border: 'none',
          background: '#fbbf24',
          color: '#111827',
          fontWeight: 900,
          fontSize: 20,
          cursor: 'pointer'
        }}
      >
        🃏 START GAME (HOST ONLY)
      </button>
    )}

    {roomError && (
      <p style={{ color: '#f87171' }}>{roomError}</p>
    )}
    <button
      onClick={() => setSetupStep('settings')}
      style={{
        padding:14,
        marginTop:20,
        borderRadius:12,
        border:'1px solid rgba(255,255,255,.3)',
        background:'transparent',
        color:'white',
        fontWeight:800,
        cursor:'pointer'
      }}
    >
      ← BACK TO SETTINGS
    </button>
  </div>
)}
              {setupStep === 'players' && (
                <div style={{position:'relative',isolation:'isolate',maxWidth:760,margin:'0 auto',padding:'24px 18px 20px',borderRadius:28,overflow:'hidden',background:'radial-gradient(ellipse at 50% 45%,rgba(16,185,129,.22),transparent 58%),linear-gradient(145deg,#052e2b 0%,#064e3b 48%,#022c22 100%)',border:'1px solid rgba(253,230,138,.32)',boxShadow:'0 18px 50px rgba(0,0,0,.35)'}}>
                  <div aria-hidden="true" style={{position:'absolute',inset:0,zIndex:-1,opacity:.12,backgroundImage:'radial-gradient(rgba(255,255,255,.8) .7px,transparent .7px)',backgroundSize:'18px 18px'}} />
                  <div aria-hidden="true" style={{position:'absolute',top:10,left:14,color:'#f8fafc',fontFamily:'Georgia,serif',fontWeight:900,fontSize:36,lineHeight:1,textAlign:'center',textShadow:'0 2px 8px rgba(0,0,0,.45)'}}>J<span style={{display:'block',fontSize:23,color:'#ef4444'}}>♥</span></div>
                  <div aria-hidden="true" style={{position:'absolute',top:10,right:14,color:'#f8fafc',fontFamily:'Georgia,serif',fontWeight:900,fontSize:36,lineHeight:1,textAlign:'center',textShadow:'0 2px 8px rgba(0,0,0,.45)'}}>J<span style={{display:'block',fontSize:23}}>♠</span></div>
                  <div aria-hidden="true" style={{position:'absolute',bottom:10,left:14,color:'#f8fafc',fontFamily:'Georgia,serif',fontWeight:900,fontSize:36,lineHeight:1,textAlign:'center',transform:'rotate(180deg)',textShadow:'0 2px 8px rgba(0,0,0,.45)'}}>J<span style={{display:'block',fontSize:23,color:'#ef4444'}}>♦</span></div>
                  <div aria-hidden="true" style={{position:'absolute',bottom:10,right:14,color:'#f8fafc',fontFamily:'Georgia,serif',fontWeight:900,fontSize:36,lineHeight:1,textAlign:'center',transform:'rotate(180deg)',textShadow:'0 2px 8px rgba(0,0,0,.45)'}}>J<span style={{display:'block',fontSize:23}}>♣</span></div>
                  <h2 style={{color:'#fbbf24',fontSize:30,fontWeight:900,letterSpacing:1,textShadow:'0 3px 12px rgba(0,0,0,.55)',margin:'6px 0 4px'}}>Choose Players</h2>
                  <p style={{color:'#d1fae5',fontSize:14,margin:'0 0 20px'}}>How many players are joining the table?</p>
                  <div style={{display:'flex',justifyContent:'center',gap:14,flexWrap:'wrap',margin:'18px 0 8px'}}>
                    {[2,3,4,5].map(n=>(
                      <button key={n} onClick={()=>setPlayersCount(n)} style={{width:150,minHeight:142,padding:'16px 12px',borderRadius:20,border:playersCount===n?'3px solid #fbbf24':'1px solid rgba(255,255,255,.22)',background:playersCount===n?'linear-gradient(145deg,#f59e0b,#fde68a)':'linear-gradient(145deg,rgba(15,23,42,.94),rgba(30,41,59,.9))',color:playersCount===n?'#111827':'#f8fafc',boxShadow:playersCount===n?'0 0 24px rgba(251,191,36,.34),inset 0 1px rgba(255,255,255,.4)':'0 8px 20px rgba(0,0,0,.28)',cursor:'pointer',transition:'all .18s ease'}}>
                        <div style={{display:'flex',justifyContent:'center',alignItems:'center',gap:5,minHeight:54,marginBottom:10,flexWrap:'wrap'}}>{Array.from({length:n},(_,i)=><span key={i} style={{display:'inline-flex',alignItems:'center',justifyContent:'center',width:n>=4?22:26,height:n>=4?38:44,color:playersCount===n?'#fff':'#f8fafc',fontSize:n>=4?25:30,lineHeight:1,filter:'drop-shadow(0 2px 3px rgba(0,0,0,.35))'}}>♟</span>)}</div>
                        <div style={{fontSize:23,fontWeight:900,letterSpacing:.4}}>{n} Players</div>
                        <div style={{fontSize:11,fontWeight:700,opacity:.78,marginTop:4}}>{n===2?'HEAD TO HEAD':`${n} AT THE TABLE`}</div>
                      </button>
                    ))}
                  </div>
                  {gameMode === 'pass' && (
                    <div style={{maxWidth:440,margin:'0 auto 22px',padding:18,borderRadius:16,background:'rgba(15,23,42,.78)',border:'1px solid rgba(255,255,255,.2)',textAlign:'left'}}>
                      <h3 style={{color:'#fbbf24',marginTop:0}}>✏️ Player Names</h3>
                      <p style={{color:'#cbd5e1',fontSize:13}}>Set a name for each person sharing the device. Player 1 uses the name from your profile.</p>
                      {[2,3,4,5].slice(0,playersCount-1).map(playerNumber => {
                        const index = playerNumber - 2;
                        const randomMode = passNameModes[index] === 'random';
                        return (
                          <div key={playerNumber} style={{margin:'14px 0',padding:12,borderRadius:12,background:'rgba(255,255,255,.06)'}}>
                            <div style={{color:'white',fontWeight:800,marginBottom:8}}>Player {playerNumber}</div>
                            <div style={{display:'flex',gap:8,marginBottom:8}}>
                              <button type="button" onClick={()=>setPassNameModes(modes=>modes.map((mode,i)=>i===index?'custom':mode))} style={{flex:1,padding:10,borderRadius:9,border:!randomMode?'2px solid #fbbf24':'1px solid #64748b',background:!randomMode?'#fbbf24':'#1e293b',color:!randomMode?'#111827':'white',fontWeight:800,cursor:'pointer'}}>✏️ Pick Name</button>
                              <button type="button" onClick={()=>setPassNameModes(modes=>modes.map((mode,i)=>i===index?'random':mode))} style={{flex:1,padding:10,borderRadius:9,border:randomMode?'2px solid #fbbf24':'1px solid #64748b',background:randomMode?'#854d0e':'#1e293b',color:'white',fontWeight:800,cursor:'pointer'}}>🎲 Random Name</button>
                            </div>
                            {randomMode ? <div style={{padding:11,borderRadius:9,background:'#334155',color:'#fde68a',textAlign:'center',fontWeight:700}}>A new random character name will be assigned when the game starts.</div> : <input value={passPlayerNames[index]} onChange={e=>setPassPlayerNames(names=>names.map((name,i)=>i===index?e.target.value:name))} placeholder={`Enter Player ${playerNumber}'s name`} style={{display:'block',boxSizing:'border-box',width:'100%',padding:12,borderRadius:10,border:'1px solid #64748b',background:'#fff',color:'#111827',fontSize:16}} />}
                          </div>
                        );
                      })}
                      <p style={{color:'#cbd5e1',fontSize:12,marginBottom:0}}>Choose independently for every player. Random names are assigned when you start a new game; picked names stay as entered.</p>
                    </div>
                  )}
                  <button onClick={()=>setSetupStep('mode')} style={{padding:12,margin:8,borderRadius:12,background:'transparent',color:'white',border:'1px solid rgba(255,255,255,.3)',cursor:'pointer'}}>← BACK</button>
                  <button onClick={()=>setSetupStep('settings')} style={{padding:14,margin:8,borderRadius:12,border:'none',background:'#fbbf24',color:'#111827',fontWeight:900,cursor:'pointer'}}>NEXT →</button>
                </div>
              )}

              {setupStep === 'settings' && (
                <div>
                  <h2 style={{ color: '#fbbf24' }}>Game Settings</h2>
                                      <div style={{margin:'10px auto 24px',maxWidth:560,background:'rgba(15,23,42,.85)',border:'1px solid rgba(251,191,36,.45)',borderRadius:18,padding:16,textAlign:'left'}}>
                                        <h3 style={{margin:'0 0 12px',color:'#fbbf24',textAlign:'center'}}>🃏 Rules & Game Presets</h3>
                                        <label style={{display:'block',fontWeight:800,marginBottom:7}}>Choose a ruleset</label>
                                        <select value={rulePreset} onChange={e=>chooseRulePreset(e.target.value)} style={{width:'100%',padding:12,borderRadius:10,fontSize:15}}>
                                          {Object.keys(PRESETS).map(name=><option key={name} value={name}>{name}</option>)}
                                          {savedRulePresets.map(item=><option key={item.name} value={item.name}>{item.name} (Saved)</option>)}
                                        </select>
                                        <p style={{color:'#cbd5e1',fontSize:13}}>Classic keeps your original British Blackjack rules. Other presets change the actual game rules below.</p>
                                        <button onClick={()=>{setRulePreset('Fully Custom');setShowRuleEditor(v=>!v);}} style={{width:'100%',padding:12,borderRadius:10,border:'1px solid #fbbf24',background:'#854d0e',color:'white',fontWeight:900,cursor:'pointer'}}>{showRuleEditor?'▲ HIDE RULE EDITOR':'⚙️ CUSTOMIZE RULES'}</button>
                                        {showRuleEditor && <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:10,marginTop:14}}>
                                          <label>Starting cards<select value={rules.startingCards} onChange={e=>setRules(r=>({...r,startingCards:Number(e.target.value)}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}>{[5,6,7,8].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
                                          <label>2 penalty<select value={rules.twoPenalty} onChange={e=>setRules(r=>({...r,twoPenalty:Number(e.target.value),stackTwos:Number(e.target.value)>0?r.stackTwos:false}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}>{[0,2,4,5].map(n=><option key={n} value={n}>{n===0?'Off':`Draw ${n}`}</option>)}</select></label>
                                          <label>Stack 2s<select value={String(rules.stackTwos)} onChange={e=>setRules(r=>({...r,stackTwos:e.target.value==='true'}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="true">Yes</option><option value="false">No</option></select></label>
                                          <label>7 effect<select value={rules.sevenEffect} onChange={e=>setRules(r=>({...r,sevenEffect:e.target.value as RuleConfig['sevenEffect']}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="off">Off</option><option value="skip">Skip next</option><option value="draw2">Next draws 2</option></select></label>
                                          <label>8 effect<select value={rules.eightEffect} onChange={e=>setRules(r=>({...r,eightEffect:e.target.value as RuleConfig['eightEffect']}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="off">Normal</option><option value="follow">Follow-up</option><option value="skip">Skip next</option><option value="wild">Wild suit</option></select></label>
                                          <label>10 reverses direction<select value={String(rules.tenReverse)} onChange={e=>setRules(r=>({...r,tenReverse:e.target.value==='true'}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="true">Yes</option><option value="false">No</option></select></label>
                                          <label>Black Jack penalty<select value={rules.blackJackPenalty} onChange={e=>setRules(r=>({...r,blackJackPenalty:Number(e.target.value)}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}>{[0,5,7,10].map(n=><option key={n} value={n}>{n===0?'Off':`Draw ${n}`}</option>)}</select></label>
                                          <label>Red Jack<select value={rules.redJackEffect} onChange={e=>setRules(r=>({...r,redJackEffect:e.target.value as RuleConfig['redJackEffect']}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="off">Normal</option><option value="cancel">Cancel penalty</option><option value="changeSuit">Change suit</option><option value="both">Cancel + change suit</option></select></label>
                                          <label>Queen effect<select value={rules.queenEffect} onChange={e=>setRules(r=>({...r,queenEffect:e.target.value as RuleConfig['queenEffect']}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="normal">Normal</option><option value="skip">Skip next</option><option value="follow">Follow-up</option></select></label>
                                          <label>Wild card rank<select value={rules.wildRank} onChange={e=>setRules(r=>({...r,wildRank:e.target.value as RuleConfig['wildRank']}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="off">None</option><option value="A">Ace</option><option value="8">8</option><option value="Q">Queen</option></select></label>
                                          <div style={{gridColumn:'1 / -1',padding:10,borderRadius:9,background:'rgba(251,191,36,.12)',color:'#fde68a',fontSize:13}}><b>Wild card:</b> A wild card can be played regardless of the current suit or rank. After playing it, choose the suit the next player must match.</div>
                                          <label>Play after drawing one<select value={String(rules.playAfterDraw)} onChange={e=>setRules(r=>({...r,playAfterDraw:e.target.value==='true'}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="false">No</option><option value="true">Yes</option></select></label>
                                          <label>Last-card missed penalty<select value={rules.lastCardPenalty} onChange={e=>setRules(r=>({...r,lastCardPenalty:Number(e.target.value)}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="-1">Pick up middle pile</option><option value="0">No penalty</option><option value="1">Draw 1</option><option value="2">Draw 2</option><option value="5">Draw 5</option></select></label>
                                          <label>Can finish on trick card<select value={String(rules.allowFinishOnTrick)} onChange={e=>setRules(r=>({...r,allowFinishOnTrick:e.target.value==='true'}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="false">No</option><option value="true">Yes</option></select></label>
                                          <label>Allow trick card as first face-up card<select value={String(rules.firstCardEffects)} onChange={e=>setRules(r=>({...r,firstCardEffects:e.target.value==='true'}))} style={{display:'block',width:'100%',padding:8,borderRadius:8}}><option value="false">No</option><option value="true">Yes</option></select></label>
                                        </div>}
                                        <div style={{marginTop:16,padding:12,borderRadius:12,background:'rgba(2,6,23,.55)',border:'1px solid rgba(251,191,36,.35)'}}>
                                          <label htmlFor="custom-ruleset-name" style={{display:'block',fontWeight:900,color:'#fbbf24',marginBottom:7}}>Name your rules</label>
                                          <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                                            <input id="custom-ruleset-name" value={presetName} onChange={e=>setPresetName(e.target.value)} maxLength={24} placeholder="e.g. Family Rules, Speed Mode" style={{flex:'1 1 200px',minWidth:0,padding:11,borderRadius:9}} />
                                            <button onClick={saveCurrentRules} disabled={!presetName.trim()} style={{padding:'11px 14px',borderRadius:9,background:presetName.trim()?'#16a34a':'#475569',color:'white',fontWeight:900,border:0,cursor:presetName.trim()?'pointer':'not-allowed'}}>SAVE NAMED RULESET</button>
                                          </div>
                                        </div>
                                        <div style={{display:'flex',justifyContent:'flex-end',marginTop:9}}><button onClick={()=>{setRules({...CLASSIC_RULES});setRulePreset('British Blackjack Classic');setPresetName('My Rules');}} style={{padding:11,borderRadius:9,background:'#334155',color:'white',fontWeight:800,border:0,cursor:'pointer'}}>RESET CLASSIC</button></div>
                                        {savedRulePresets.length>0 && <div style={{marginTop:12}}><b>Saved presets</b>{savedRulePresets.map(item=><div key={item.name} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,padding:'7px 0',borderBottom:'1px solid rgba(255,255,255,.12)'}}><span>{item.name}</span><button onClick={()=>deleteSavedRules(item.name)} style={{padding:'6px 10px',borderRadius:8,background:'#991b1b',color:'white',border:0,cursor:'pointer'}}>Delete</button></div>)}</div>}
                                      </div>

                                      {gameMode==='local' && <div style={{margin:'10px auto 24px',maxWidth:430,background:'rgba(15,23,42,.7)',border:'1px solid rgba(255,255,255,.18)',borderRadius:16,padding:16}}>
                                        <h3 style={{margin:'0 0 12px',color:'#fbbf24'}}>🤖 Difficulty</h3>
                                        <div style={{display:'flex',gap:10,justifyContent:'center',flexWrap:'wrap'}}>
                                          {([{id:'easy',label:'🟢 EASY'},{id:'medium',label:'🟡 MEDIUM'},{id:'hard',label:'🔴 HARD'}] as const).map(option=><button key={option.id} onClick={()=>setAiDifficulty(option.id)} style={{flex:1,minWidth:105,padding:13,borderRadius:12,border:aiDifficulty===option.id?'2px solid #fbbf24':'1px solid rgba(255,255,255,.2)',background:aiDifficulty===option.id?'#854d0e':'#0f172a',color:'white',fontWeight:800,cursor:'pointer'}}>{option.label}</button>)}
                                        </div>
                                      </div>}

                                      {gameMode==='local' && <div style={{margin:'10px auto 24px',maxWidth:430,background:'rgba(15,23,42,.7)',border:'1px solid rgba(255,255,255,.18)',borderRadius:16,padding:16}}>
                                        <h3 style={{margin:'0 0 12px',color:'#fbbf24'}}>Game Speed</h3>
                                        <div style={{display:'flex',gap:12,justifyContent:'center',flexWrap:'wrap'}}>
                                          <button onClick={()=>setAiSpeed('fast')} style={{flex:1,minWidth:130,padding:14,borderRadius:12,border:aiSpeed==='fast'?'2px solid #fbbf24':'1px solid rgba(255,255,255,.2)',background:aiSpeed==='fast'?'#854d0e':'#0f172a',color:'white',fontWeight:800,cursor:'pointer'}}>⚡ FAST</button>
                                          <button onClick={()=>setAiSpeed('realistic')} style={{flex:1,minWidth:130,padding:14,borderRadius:12,border:aiSpeed==='realistic'?'2px solid #fbbf24':'1px solid rgba(255,255,255,.2)',background:aiSpeed==='realistic'?'#854d0e':'#0f172a',color:'white',fontWeight:800,cursor:'pointer'}}>🕒 REALISTIC</button>
                                        </div>
                                      </div>}
                    
                                      <div style={{margin:'10px auto 24px',maxWidth:430,background:'rgba(15,23,42,.7)',border:'1px solid rgba(255,255,255,.18)',borderRadius:16,padding:16}}>
                                        <h3 style={{margin:'0 0 12px',color:'#fbbf24'}}>Table Card Display</h3>
                                        <div style={{display:'flex',gap:12,justifyContent:'center',flexWrap:'wrap'}}>
                                          <button onClick={()=>setTableStyle('messy')} style={{flex:1,minWidth:130,padding:14,borderRadius:12,border:tableStyle==='messy'?'2px solid #fbbf24':'1px solid rgba(255,255,255,.2)',background:tableStyle==='messy'?'#854d0e':'#0f172a',color:'white',fontWeight:800,cursor:'pointer'}}>🃏 MESSY STACK</button>
                                          <button onClick={()=>setTableStyle('neat')} style={{flex:1,minWidth:130,padding:14,borderRadius:12,border:tableStyle==='neat'?'2px solid #fbbf24':'1px solid rgba(255,255,255,.2)',background:tableStyle==='neat'?'#854d0e':'#0f172a',color:'white',fontWeight:800,cursor:'pointer'}}>▤ NEAT STACK</button>
                                        </div>
                                        <div style={{marginTop:16}}>
                                          <h3 style={{margin:'8px 0 12px',color:'#fbbf24'}}>Card Table Felt</h3>
                                          <div style={{display:'flex',flexWrap:'wrap',gap:8,justifyContent:'center'}}>
                                            {feltOptions.map(option=><button key={option.color} onClick={()=>setFeltColor(option.color)} style={{display:'flex',alignItems:'center',gap:8,padding:'10px 12px',borderRadius:12,border:feltColor===option.color?'3px solid #fbbf24':'1px solid rgba(255,255,255,.35)',background:'#0f172a',color:'white',cursor:'pointer',fontWeight:800}}><span style={{width:22,height:22,borderRadius:50,background:option.color,border:'2px solid white'}}/>{option.name}</button>)}
                                          </div>
                                        </div>
                                      </div>
                    
                                      <button onClick={()=>setSetupStep('players')} style={{padding:12,margin:8,borderRadius:12,background:'transparent',color:'white',border:'1px solid rgba(255,255,255,.3)',cursor:'pointer'}}>← BACK</button>
                                      <button onClick={gameMode === 'online' ? createOnlineRoom : startGame} style={{width:'min(100%,380px)',padding:'18px 28px',borderRadius:16,border:'none',background:'linear-gradient(90deg,#f59e0b,#fbbf24)',color:'#111827',fontSize:22,fontWeight:900,letterSpacing:1,cursor:'pointer'}}>▶ START GAME</button>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div style={{ textAlign: 'left', background: 'rgba(2,6,23,.65)', padding: 22, borderRadius: 18, border: '1px solid rgba(255,255,255,.12)' }}>
                                  <h2 style={{ color: '#fbbf24', textAlign: 'center' }}>How to Play</h2>
                                  <p>Match the top card by <b>suit</b> or <b>rank</b>. Be the first player to get rid of every card.</p>
                                  <ul style={{ lineHeight: 1.9, paddingLeft: 22 }}>
                                    <li><b>2:</b> The next player picks up 2 cards. Twos can stack.</li>
                                    <li><b>Black Jacks (♠/♣):</b> Add a 7-card penalty and choose a suit.</li>
                                    <li><b>Red Jacks (♥/♦):</b> Cancel a Black Jack penalty and/or choose a suit.</li>
                                    <li><b>7:</b> Skip the next player.</li>
                                    <li><b>8 and Queen:</b> You must immediately play again with a matching suit or rank.</li>
                                    <li><b>10:</b> Reverse direction when playing with 3 or more players.</li>
                                    <li><b>Last Card:</b> Call LAST CARD when you have one card left.</li>
                                    <li>You cannot finish the game by playing a trick card.</li>
                                  </ul>
                                  <button onClick={() => setShowHowToPlay(false)} style={{ display: 'block', margin: '20px auto 0', padding: '12px 26px', borderRadius: 12, border: 'none', background: '#fbbf24', color: '#111827', fontWeight: 800, cursor: 'pointer' }}>← BACK TO MENU</button>
                                </div>
                              )}
                            </div>
                          )}
                    
                          {started && (
                            <div className="bj-game-layout" style={{ maxWidth: 1200, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
                              <style>{`
                                .bj-opponent-wrap { position:relative; background: transparent; border: 0; border-radius: 0; padding: 10px; box-shadow: none; }
                                .bj-opponent-grid { display:flex; justify-content:space-evenly; align-items:flex-start; gap:10px; flex-wrap:wrap; }
                                .bj-opponent-card { max-width:190px; width: min(190px, 30vw); box-sizing:border-box; transition:box-shadow .25s ease, transform .25s ease, border-color .25s ease; }
                                .bj-opponent-card.bj-active-seat { box-shadow:none !important; transform:scale(1.04); border:0 !important; animation:none !important; }
                                .bj-opponent-card.bj-active-seat > div:first-child { animation: bj-avatar-ring 1.15s ease-in-out infinite; }
                                @keyframes bj-seat-pulse { 0%,100% { box-shadow:0 0 12px var(--seat-glow),0 0 4px var(--seat-glow); } 50% { box-shadow:0 0 34px var(--seat-glow),0 0 16px var(--seat-glow); } }
                                @keyframes bj-avatar-ring { 0%,100% { box-shadow:0 0 8px var(--seat-glow),0 0 0 3px var(--seat-glow); } 50% { box-shadow:0 0 24px var(--seat-glow),0 0 0 7px var(--seat-glow); } }
                                .bj-center-table { border-radius: 50% !important; width: min(100%, 900px) !important; margin-left:auto !important; margin-right:auto !important; box-sizing:border-box !important; padding: clamp(10px, 3vw, 28px) !important; }
                                .bj-player-identity { max-width: 760px; width:100%; box-sizing:border-box; margin: 0 auto !important; }
                                .bj-player-identity.bj-active-seat { animation:none !important; box-shadow:none !important; }
                                .bj-player-hand { max-width: 900px; width:100%; box-sizing:border-box; margin:0 auto !important; }
                                .bj-table-draw { display:block; margin:0 auto 12px; padding:10px 18px; border-radius:999px; border:2px solid #fbbf24; background:linear-gradient(145deg,#fbbf24,#d97706); color:#111827; font-weight:900; font-size:clamp(13px,2vw,17px); box-shadow:0 5px 15px rgba(0,0,0,.3); touch-action:manipulation; }
                                @media (max-width: 600px) { .bj-game-layout { padding: 0 !important; gap: 9px !important; } .bj-opponent-wrap { padding:6px; border-radius:18px; gap:6px !important; align-items:flex-start !important; } .bj-opponent-grid { gap:6px; } .bj-opponent-card { width: calc(50% - 6px) !important; min-width:0 !important; padding:6px !important; border-radius:16px !important; } .bj-opponent-card > div:first-child { width:74px !important; height:74px !important; font-size:42px !important; } .bj-opponent-card strong { font-size:11px !important; overflow-wrap:anywhere; } .bj-opponent-card > div:nth-child(3) { font-size:18px !important; font-weight:900 !important; } .bj-center-table { min-height:210px !important; border-width:5px !important; border-radius:28px !important; padding:8px !important; } .bj-center-table > div:first-of-type { gap:8px !important; } .bj-center-table > div:first-of-type > button { min-height:190px !important; } .bj-center-table > div:first-of-type > div { flex-basis:82px !important; } .bj-center-table h2 { font-size:16px !important; } .bj-player-identity { padding:6px !important; gap:6px !important; border-radius:16px !important; } .bj-player-identity > div:first-child { width:46px !important; height:46px !important; font-size:27px !important; } .bj-player-hand { padding:8px !important; border-radius:18px !important; } .bj-player-hand > div:first-child { font-size:30px !important; } .bj-player-hand h2 { font-size:18px !important; } .bj-player-hand h3 { font-size:14px !important; } .bj-player-hand button { touch-action: manipulation; } .bj-table-draw { padding:9px 13px; font-size:13px; margin-bottom:8px; } }
                              `}</style>
                              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, flexWrap: 'wrap' }}>
                                <button onClick={() => { setPaused(true); setShowCurrentRules(true); }} disabled={!!winner} style={{ padding: '6px 4px', border: 0, background: 'transparent', color: 'white', fontWeight: 800, cursor: 'pointer' }}>📖 CURRENT RULES</button>
                                <button onClick={() => setPaused(true)} disabled={paused || !!winner} style={{ padding: '6px 4px', border: 0, background: 'transparent', color: 'white', fontWeight: 800, cursor: 'pointer' }}>⏸ PAUSE</button>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, flexWrap: 'wrap', padding: '4px 0', background: 'transparent', border: 0, boxShadow: 'none' }}>
                                <h2 style={{ margin: '0', letterSpacing: 2, color: '#fbbf24' }}>🃏 BRITISH BLACKJACK 🃏</h2>
                              </div>
                    
                              {showCurrentRules && (
                                <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(2,6,23,.94)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
                                  <div style={{ width: 'min(100%, 560px)', maxHeight: '90vh', overflowY: 'auto', background: 'linear-gradient(145deg,#064e3b,#020617)', border: '1px solid #fbbf24', borderRadius: 22, padding: 22, boxShadow: '0 20px 60px rgba(0,0,0,.55)', color: 'white' }}>
                                    <h1 style={{ color: '#fbbf24', margin: '0 0 6px', textAlign: 'center' }}>📖 CURRENT GAME RULES</h1>
                                    <p style={{ color: '#d1fae5', textAlign: 'center', margin: '0 0 16px' }}>These are the rules active in this game.</p>
                                    <div style={{ display: 'grid', gap: 9 }}>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Starting hand:</b> Each player starts with {rules.startingCards} cards.</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>2:</b> A player who is hit by a 2 picks up {rules.twoPenalty} card{rules.twoPenalty === 1 ? '' : 's'}. {rules.stackTwos ? 'Twos can be stacked.' : 'Twos cannot be stacked.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>7:</b> {rules.sevenEffect === 'off' ? 'No special effect.' : rules.sevenEffect === 'skip' ? 'Skips the next player.' : 'Makes the next player pick up 2 cards.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>8:</b> {rules.eightEffect === 'off' ? 'No special effect.' : rules.eightEffect === 'follow' ? 'Requires a follow-up play.' : rules.eightEffect === 'skip' ? 'Skips the next player.' : 'Acts as a wild card.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>10:</b> {rules.tenReverse ? 'Reverses play direction (when there are more than 2 players).' : 'No reverse effect.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Black Jacks (♠/♣):</b> {rules.blackJackPenalty > 0 ? 'The next player picks up ' + rules.blackJackPenalty + ' cards.' : 'No pickup penalty.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Red Jacks (♥/♦):</b> {rules.redJackEffect === 'off' ? 'No special effect.' : rules.redJackEffect === 'cancel' ? 'Cancel a Black Jack penalty.' : rules.redJackEffect === 'changeSuit' ? 'Allow the player to change suit.' : 'Cancel a Black Jack penalty and allow the player to change suit.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Queen:</b> {rules.queenEffect === 'normal' ? 'No special effect.' : rules.queenEffect === 'skip' ? 'Skips the next player.' : rules.queenEffect === 'follow' ? 'Requires a follow-up play.' : 'Swap hands with the next player.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Wild card rank:</b> {rules.wildRank === 'off' ? 'No additional wild rank is selected.' : (rules.wildRank === 'A' ? 'Aces' : rules.wildRank === '8' ? 'Eights' : 'Queens') + ' can be played regardless of the current suit or rank; after playing one, choose the suit the next player must match.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Draw until playable:</b> {rules.drawUntilPlayable ? 'Keep drawing until you get a playable card or the deck runs out.' : 'Draw one card when required.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Play after drawing:</b> {rules.playAfterDraw ? 'You may play the card you just drew if it is playable.' : 'You cannot play the card immediately after drawing.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Last-card penalty:</b> {rules.lastCardPenalty < 0 ? 'No pickup penalty is set.' : 'Failing to call last card results in picking up ' + rules.lastCardPenalty + ' cards.'}</div>
                                      <div style={{ padding: 11, borderRadius: 10, background: 'rgba(15,23,42,.75)' }}><b style={{ color: '#fbbf24' }}>Finish on a trick card:</b> {rules.allowFinishOnTrick ? 'Allowed.' : 'Not allowed.'}</div>
                                    </div>
                                    <button onClick={() => { setShowCurrentRules(false); setPaused(false); }} style={{ display: 'block', width: '100%', padding: 14, marginTop: 18, borderRadius: 12, border: 'none', background: '#fbbf24', color: '#111827', fontWeight: 900, cursor: 'pointer' }}>← BACK TO GAME</button>
                                  </div>
                                </div>
                              )}

                              {winner && showResults && (
                                <div style={{ position: 'fixed', inset: 0, zIndex: 1500, background: 'rgba(2,6,23,.97)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
                                  <div style={{ width: 'min(100%, 620px)', maxHeight: '94vh', overflowY: 'auto', background: 'linear-gradient(145deg,#064e3b,#020617)', border: '2px solid #fbbf24', borderRadius: 24, padding: 22, color: 'white', boxShadow: '0 20px 60px rgba(0,0,0,.6)' }}>
                                    <div style={{ textAlign: 'center' }}><div style={{ fontSize: 54 }}>🏆</div><h1 style={{ color: '#fbbf24', margin: '4px 0' }}>VICTORY!</h1><h2 style={{ margin: '0 0 8px' }}>{winner} WINS</h2><p style={{ color: '#d1fae5', margin: 0 }}>{players.length}-player game · {gameMode === 'local' ? `${aiDifficulty.toUpperCase()} AI` : 'Pass & Play'}</p></div>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10, margin: '20px 0' }}>
                                      <div style={{ background: 'rgba(15,23,42,.8)', borderRadius: 12, padding: 14 }}><div style={{ color: '#cbd5e1', fontSize: 12 }}>GAMES PLAYED</div><strong style={{ fontSize: 27 }}>{(statsStore[(players[0]?.name || profileName).trim().toLowerCase()]?.overall.games || 0)}</strong></div>
                                      <div style={{ background: 'rgba(15,23,42,.8)', borderRadius: 12, padding: 14 }}><div style={{ color: '#cbd5e1', fontSize: 12 }}>WINS</div><strong style={{ fontSize: 27 }}>{(statsStore[(players[0]?.name || profileName).trim().toLowerCase()]?.overall.wins || 0)}</strong></div>
                                      <div style={{ background: 'rgba(15,23,42,.8)', borderRadius: 12, padding: 14 }}><div style={{ color: '#cbd5e1', fontSize: 12 }}>WIN RATE</div><strong style={{ fontSize: 27 }}>{(() => { const b = statsStore[(players[0]?.name || profileName).trim().toLowerCase()]?.overall; return b?.games ? `${Math.round(b.wins / b.games * 100)}%` : '0%'; })()}</strong></div>
                                      <div style={{ background: 'rgba(15,23,42,.8)', borderRadius: 12, padding: 14 }}><div style={{ color: '#cbd5e1', fontSize: 12 }}>BEST WIN STREAK</div><strong style={{ fontSize: 27 }}>{statsStore[(players[0]?.name || profileName).trim().toLowerCase()]?.overall.bestStreak || 0}</strong></div>
                                    </div>
                                    <div style={{ marginTop: 8, padding: 14, borderRadius: 12, background: 'rgba(15,23,42,.8)' }}>
                                      <h3 style={{ color: '#fbbf24', margin: '0 0 10px' }}>YOUR PLAYER-COUNT RECORD</h3>
                                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>{[2,3,4,5].map(n => { const b = statsStore[(players[0]?.name || profileName).trim().toLowerCase()]?.byPlayerCount[String(n)] || emptyBucket(); return <div key={n} style={{ background: 'rgba(255,255,255,.06)', borderRadius: 8, padding: 9 }}><b>{n} Players</b><div style={{ fontSize: 12, color: '#cbd5e1' }}>{b.wins} wins / {b.games} games · {b.games ? Math.round(b.wins/b.games*100) : 0}%</div></div>; })}</div>
                                      <h3 style={{ color: '#fbbf24', margin: '14px 0 10px' }}>YOUR AI DIFFICULTY RECORD</h3>
                                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>{['easy','medium','hard'].map(level => { const b = statsStore[(players[0]?.name || profileName).trim().toLowerCase()]?.byDifficulty[level] || emptyBucket(); return <div key={level} style={{ background: 'rgba(255,255,255,.06)', borderRadius: 8, padding: 9 }}><b style={{ textTransform: 'uppercase' }}>{level}</b><div style={{ fontSize: 11, color: '#cbd5e1' }}>{b.wins}/{b.games} wins</div></div>; })}</div>
                                    </div>
                                    <p style={{ textAlign: 'center', color: '#fde68a', fontSize: 13 }}>Your results are saved on this device.</p>
                                    <button onClick={startGame} style={{ display: 'block', width: '100%', padding: 15, marginTop: 12, borderRadius: 12, border: 0, background: '#fbbf24', color: '#111827', fontWeight: 900, cursor: 'pointer' }}>↻ REMATCH</button>
                                    <button onClick={() => { setShowResults(false); setShowLeaderboards(true); }} style={{ display: 'block', width: '100%', padding: 15, marginTop: 10, borderRadius: 12, border: '1px solid #fbbf24', background: '#14532d', color: 'white', fontWeight: 900, cursor: 'pointer' }}>🏆 LEADERBOARDS</button>
                                    <button onClick={() => { setShowResults(false); setShowLeaderboards(false); setStarted(false); setPaused(false); setWinner(null); setSetupStep('home'); setHandoffCountdown(0); }} style={{ display: 'block', width: '100%', padding: 15, marginTop: 10, borderRadius: 12, border: '1px solid rgba(255,255,255,.25)', background: 'rgba(15,23,42,.8)', color: 'white', fontWeight: 900, cursor: 'pointer' }}>⌂ MAIN MENU</button>
                                  </div>
                                </div>
                              )}

                              {showLeaderboards && (
                                <div style={{ position: 'fixed', inset: 0, zIndex: 1600, background: 'rgba(2,6,23,.97)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
                                  <div style={{ width: 'min(100%, 650px)', maxHeight: '94vh', overflowY: 'auto', background: 'linear-gradient(145deg,#064e3b,#020617)', border: '2px solid #fbbf24', borderRadius: 24, padding: 22, color: 'white' }}>
                                    <h1 style={{ color: '#fbbf24', textAlign: 'center', marginTop: 0 }}>🏆 LEADERBOARDS</h1>
                                    <p style={{ textAlign: 'center', color: '#cbd5e1', fontSize: 13 }}>Ranked by wins · Saved locally on this device</p>
                                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                                      <select value={leaderboardPlayerCount} onChange={e => setLeaderboardPlayerCount(e.target.value)} style={{ flex: 1, minWidth: 130, padding: 10, borderRadius: 9 }}><option value="all">All player counts</option>{[2,3,4,5].map(n=><option key={n} value={String(n)}>{n} players</option>)}</select>
                                      <select value={leaderboardDifficulty} onChange={e => setLeaderboardDifficulty(e.target.value)} style={{ flex: 1, minWidth: 130, padding: 10, borderRadius: 9 }}><option value="all">All AI difficulties</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
                                    </div>
                                    {Object.values(statsStore).sort((a,b) => { const aa = leaderboardPlayerCount !== 'all' && leaderboardDifficulty !== 'all' ? (a.byPlayerCountAndDifficulty[`${leaderboardPlayerCount}-${leaderboardDifficulty}`] || emptyBucket()) : leaderboardDifficulty !== 'all' ? (a.byDifficulty[leaderboardDifficulty] || emptyBucket()) : leaderboardPlayerCount !== 'all' ? (a.byPlayerCount[leaderboardPlayerCount] || emptyBucket()) : a.overall; const bb = leaderboardPlayerCount !== 'all' && leaderboardDifficulty !== 'all' ? (b.byPlayerCountAndDifficulty[`${leaderboardPlayerCount}-${leaderboardDifficulty}`] || emptyBucket()) : leaderboardDifficulty !== 'all' ? (b.byDifficulty[leaderboardDifficulty] || emptyBucket()) : leaderboardPlayerCount !== 'all' ? (b.byPlayerCount[leaderboardPlayerCount] || emptyBucket()) : b.overall; const aw = aa; const bw = bb; return bw.wins - aw.wins || (bw.games ? bw.wins/bw.games : 0) - (aw.games ? aw.wins/aw.games : 0); }).map((record, index) => { const bucket = leaderboardPlayerCount !== 'all' && leaderboardDifficulty !== 'all' ? (record.byPlayerCountAndDifficulty[`${leaderboardPlayerCount}-${leaderboardDifficulty}`] || emptyBucket()) : leaderboardDifficulty !== 'all' ? (record.byDifficulty[leaderboardDifficulty] || emptyBucket()) : leaderboardPlayerCount !== 'all' ? (record.byPlayerCount[leaderboardPlayerCount] || emptyBucket()) : record.overall; return <div key={record.playerName} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: 12, margin: '7px 0', borderRadius: 10, background: 'rgba(15,23,42,.8)' }}><strong>{index + 1}. {record.playerName}</strong><span>{bucket.wins} wins · {bucket.games ? Math.round(bucket.wins/bucket.games*100) : 0}%</span></div>; })}
                                    {Object.keys(statsStore).length === 0 && <p style={{ textAlign: 'center', color: '#cbd5e1' }}>No completed games yet. Finish a game to appear here.</p>}
                                    <button onClick={() => { setShowLeaderboards(false); if (winner) setShowResults(true); }} style={{ display: 'block', width: '100%', padding: 14, marginTop: 18, borderRadius: 12, border: 0, background: '#fbbf24', color: '#111827', fontWeight: 900, cursor: 'pointer' }}>← BACK</button>
                                  </div>
                                </div>
                              )}

                              {paused && !showCurrentRules && (
                                <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(2,6,23,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
                                  <div style={{ width: 'min(100%, 420px)', background: 'linear-gradient(145deg,#064e3b,#020617)', border: '1px solid #fbbf24', borderRadius: 24, padding: 30, boxShadow: '0 20px 60px rgba(0,0,0,.5)' }}>
                                    <h1 style={{ color: '#fbbf24', marginTop: 0 }}>GAME PAUSED</h1>
                                    <p style={{ color: '#d1fae5' }}>The game and AI turn timer are paused.</p>
                                    <button onClick={() => setPaused(false)} style={{ display: 'block', width: '100%', padding: 16, margin: '12px 0', borderRadius: 12, border: 'none', background: '#fbbf24', color: '#111827', fontWeight: 900, cursor: 'pointer' }}>▶ RESUME GAME</button>
                                    <button onClick={() => { setStarted(false); setPaused(false); setWinner(null); setPlayers([]); setDeck([]); setPile([]); setTurn(0); setDirection(1); setChoosingSuit(false); setChosenSuit(null); setPickupTwo(0); setBlackJackPenalty(0); setFollowCard(null); setLastCardCalled(null); setLastCardGrace(false); setLastCardTimer(5); setHandoffCountdown(0); setHistoryModalOpen(false); setPlayedHistory([]); setShowHowToPlay(false); setMessage('Choose the number of players to start a new game.'); setSetupStep('players'); }} style={{ display: 'block', width: '100%', padding: 14, margin: '12px 0', borderRadius: 12, border: '1px solid white', background: 'rgba(15,23,42,.8)', color: 'white', fontWeight: 800, cursor: 'pointer' }}>↻ RESTART GAME</button>
                                    <button onClick={() => { setStarted(false); setPaused(false); setWinner(null); setChoosingSuit(false); setChosenSuit(null); setSetupStep('home'); setShowHowToPlay(false); setHandoffCountdown(0); }} style={{ display: 'block', width: '100%', padding: 14, margin: '12px 0', borderRadius: 12, border: '1px solid rgba(255,255,255,.25)', background: 'rgba(15,23,42,.8)', color: 'white', fontWeight: 800, cursor: 'pointer' }}>← EXIT TO MENU</button>
                                  </div>
                                </div>
                              )}
                    
                              {gameMode === 'pass' && handoffCountdown > 0 && !winner && (
                                <div style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(2,6,23,.97)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
                                  <div style={{ width: 'min(100%, 420px)', background: 'linear-gradient(145deg,#064e3b,#020617)', border: '2px solid #fbbf24', borderRadius: 24, padding: 30, boxShadow: '0 20px 60px rgba(0,0,0,.6)' }}>
                                    <h1 style={{ color: '#fbbf24' }}>PASS THE DEVICE</h1>
                                    <h2>{players[turn]?.name || `Player ${turn + 1}`}</h2>
                                    <p>Keep your cards private. Get ready for your turn.</p>
                                    <div style={{ fontSize: 72, fontWeight: 900, color: '#fbbf24' }}>{handoffCountdown}</div>
                                  </div>
                                </div>
                              )}
                    
                              {/* Character-style opponents around the game table */}
                              <div className="bj-opponent-wrap" style={{display:'flex',alignItems:'center',gap:12,width:'100%',boxSizing:'border-box'}}>
                                {gameMode === 'local' && <div style={{flex:'0 0 auto',alignSelf:'flex-start',color:'#e2e8f0',fontSize:12,fontWeight:900,letterSpacing:1,padding:'6px 9px',border:'1px solid rgba(255,255,255,.25)',borderRadius:999,background:'rgba(15,23,42,.45)',whiteSpace:'nowrap'}}>{aiDifficulty.toUpperCase()}</div>}
                                <div className="bj-opponent-grid" style={{flex:'1 1 auto',minWidth:0}}>
                                {players.filter((_, index) =>
  gameMode === 'online'
    ? index !== myOnlineSeat
    : gameMode === 'local'
      ? index !== 0
      : index !== turn
).map((player) => {
                                    const originalIndex = players.indexOf(player);
                                    const avatarSet = player.avatar || ['🛡️','🧙','🥷','🐉','🦸','🧝','🤖','🦊','👑','⚡'][originalIndex % 10];
                                    const color = player.color || playerColors[playerColorSelections[originalIndex] ?? originalIndex];
                                    const isCurrent = originalIndex === turn;
                                    return (
                                      <div key={player.name} className={`bj-opponent-card ${isCurrent ? 'bj-active-seat' : ''}`} style={{ '--seat-glow': color, width: 190, minWidth: 150, background: 'transparent', color: 'white', border: '0', boxShadow: 'none', borderRadius: 0, padding: 12, textAlign: 'center', transform: isCurrent ? 'scale(1.04)' : 'none' } as React.CSSProperties}>
                                        <div style={{ width: 74, height: 74, margin: '0 auto 8px', borderRadius: '50%', background: color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 46, border: '3px solid rgba(255,255,255,.85)', boxShadow: '0 5px 12px rgba(0,0,0,.3)' }}>{player.sketch ? <img src={player.sketch} alt={player.name} style={{width:'100%',height:'100%',objectFit:'cover'}}/> : avatarSet}</div>
                                        <strong style={{ display: 'block', fontSize: 15 }}>{player.name}{isCurrent ? ' • TURN' : ''}</strong>
                                        <div style={{ margin: '7px 0', fontSize: 18, fontWeight: 900, color: '#ffffff', lineHeight: 1.1 }}>{gameMode === 'online'
  ? (player.cardCount ?? player.hand.length)
  : player.hand.length}</div>
                                        <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', flexWrap: 'nowrap', height: 116, width: '100%', overflow: 'visible', paddingTop: 2 }}>
                                        {Array.from({
  length: gameMode === 'online'
    ? (player.cardCount ?? player.hand.length)
    : player.hand.length
}).map((_, i) => (
                                            <div key={i} style={{ position: 'relative', zIndex: i + 1, width: 78, height: 112, marginLeft: i === 0 ? 0 : -62, flex: '0 0 78px', background: 'linear-gradient(145deg,#1e3a8a,#1d4ed8 48%,#172554)', borderRadius: 12, border: '2px solid #f8fafc', boxShadow: '0 3px 8px rgba(0,0,0,.35)', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', transform: `rotate(${(i - ((gameMode === 'online' ? (player.cardCount ?? player.hand.length) : player.hand.length) - 1) / 2) * 3}deg)` }}>
                                              <div style={{ position: 'absolute', inset: 5, border: '1px solid rgba(255,255,255,.75)', borderRadius: 8, background: 'repeating-linear-gradient(45deg,rgba(255,255,255,.12) 0,rgba(255,255,255,.12) 2px,transparent 2px,transparent 7px)' }} />
                                              <span style={{ position: 'relative', color: '#fff', fontSize: 30, fontWeight: 900, textShadow: '0 1px 3px rgba(0,0,0,.7)' }}>♠</span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>

                              <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:12, width:'100%', maxWidth:900, margin:'8px auto 0', padding:'0 8px', boxSizing:'border-box', color:'white', fontSize:15, fontWeight:700, textAlign:'center' }}>
                                {message}
                              </div>
                              {/* Center table */}
                              <div className="bj-center-table" style={{ ...panelStyle, margin: 0, borderRadius: 0, background: 'transparent', border: 0, boxShadow: 'none' }}>
                                <div style={{display:'flex',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:12,flexWrap:'nowrap',width:'100%',maxWidth:680,margin:'14px auto 18px'}}>
                                  <button onClick={() => setHistoryModalOpen(true)} style={{ display: 'block', flex:'1 1 0', margin: 0, width: 'auto', minWidth:0, minHeight: tableStyle === 'messy' ? 230 : 210, position: 'relative', border: '10px solid #5b341b', borderRadius: '50%', background: feltColor, cursor: 'pointer', overflow: 'hidden', boxShadow: 'inset 0 0 0 5px rgba(255,255,255,.12), inset 0 0 35px rgba(0,0,0,.45), 0 12px 25px rgba(0,0,0,.45)', outline: '3px solid #b88950' }}>
                                  {tableStyle === 'messy' ? (
                                    <div style={{ position: 'relative', width: 250, height: 175, margin: '25px auto 35px' }}>
                                      {playedHistory.slice(-12).map((entry, i, arr) => {
                                        const card = entry.card;
                                        const isTop = i === arr.length - 1;
                                        const spread = i - (arr.length - 1);
                                        const x = isTop ? 0 : (((i * 13) % 7) - 3) * 4 + spread * 1.5;
                                        const y = isTop ? 0 : (((i * 9) % 7) - 3) * 3 + spread * 1.2;
                                        const rotation = isTop ? 0 : (((i * 23) % 31) - 15);
                    
                                        return (
                                          <div key={`${card.rank}${card.suit}-history-${i}`} style={{ position: 'absolute', left: `calc(50% + ${x}px)`, top: `calc(50% + ${y}px)`, transform: `translate(-50%, -50%) rotate(${rotation}deg)`, zIndex: i + 1, width: 78, height: 112, background: 'white', color: cardColor(card.suit), border: '2px solid #d1d5db', borderRadius: 11, boxShadow: '0 4px 12px rgba(0,0,0,.45)', padding: 5, boxSizing: 'border-box', fontWeight: 800, textAlign: 'left' }}>
                                            <div style={{ fontSize: 17 }}>{card.rank}</div>
                                            <div style={{ fontSize: 34, textAlign: 'center' }}>{card.suit}</div>
                                            <div style={{ fontSize: 17, textAlign: 'right' }}>{card.rank}</div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div style={{ position: 'relative', width: 250, height: 175, margin: '25px auto 35px' }}>
                                      {playedHistory.slice(-6).map((entry, i, arr) => {
                                        const card = entry.card;
                                        const isTop = i === arr.length - 1;
                                        return (
                                          <div key={`${card.rank}${card.suit}-neat-${i}`} style={{ position: 'absolute', left: '50%', top: `calc(50% + ${((arr.length - 1 - i) * -5)}px)`, transform: `translate(-50%, -50%) ${isTop ? '' : 'rotate(0deg)'}`, zIndex: i + 1, marginLeft: `${(arr.length - 1 - i) * -4}px` }}>
                                            <PlayingCard card={card} disabled />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                  <div style={{ position: 'absolute', bottom: 6, left: 0, right: 0, color: '#fbbf24', fontWeight: 900, fontSize: 12, textShadow: '0 2px 4px #000' }}>CARD HISTORY</div>
                                  </button>
                                  <div style={{display:'flex',flex:'0 0 96px',flexDirection:'column',alignItems:'center',gap:8,minWidth:0}}>
                                    <div style={{color:'#fbbf24',fontWeight:900,fontSize:14}}>DRAW PILE</div>
                                    <button
  onClick={drawOne}
  disabled={
    (gameMode === 'local' && turn !== 0) ||
    (gameMode === 'online' && turn !== myOnlineSeat) ||
    !!winner ||
    choosingSuit ||
    handoffCountdown > 0
  } aria-label="Draw card from deck" style={{position:'relative',width:80,height:118,border:0,background:'transparent',cursor:(gameMode === 'local' && turn !== 0) || !!winner || choosingSuit || handoffCountdown > 0?'not-allowed':'pointer',opacity:(gameMode === 'local' && turn !== 0) || !!winner || choosingSuit || handoffCountdown > 0 ? .55 : 1,padding:0,touchAction:'manipulation'}}>
                                      <div style={{position:'absolute',left:0,top:0,width:70,height:104,borderRadius:10,background:'repeating-linear-gradient(45deg,#1e3a8a,#1e3a8a 6px,#2563eb 6px,#2563eb 12px)',border:'3px solid #f8fafc',boxShadow:'0 5px 12px rgba(0,0,0,.45)',display:'flex',alignItems:'center',justifyContent:'center',color:'white',fontSize:30,fontWeight:900}}>♠</div>
                                    </button>
                                    <div style={{color:'white',fontWeight:800,fontSize:13}}>
  {gameMode === 'online' ? onlineDeckCount : deck.length} cards left
</div>
                                    <div style={{color:'#fbbf24',fontWeight:900,fontSize:12}}>{pickupTwo > 0 ? `PICK UP ${pickupTwo}` : blackJackPenalty > 0 ? `PICK UP ${blackJackPenalty}` : ''}</div>
                                  </div>
                                </div>

                                {pickupTwo > 0 && <h3 style={{ color: '#fbbf24' }}>Pickup 2 penalty: {pickupTwo}</h3>}
                                {blackJackPenalty > 0 && <h3 style={{ color: '#fbbf24' }}>Black Jack penalty: {blackJackPenalty}</h3>}
                                {followCard && <h3 style={{ color: '#fbbf24' }}>Follow {followCard.rank}: match suit or rank!</h3>}
                              </div>
                              <div style={{ width:'100%', maxWidth:900, margin:'-8px auto 8px', padding:'0 8px', boxSizing:'border-box', display:'flex', alignItems:'center', justifyContent:'space-between', color:'white', fontWeight:800, fontSize:14 }}>
                                <div style={{ display:'flex', alignItems:'center', textAlign:'left' }}>
                                  ACTIVE SUIT: <span style={{ color: red(activeSuit) ? '#fca5a5' : 'white', fontSize: 38, lineHeight: 1, verticalAlign: 'middle', display: 'inline-block', marginLeft: 8 }}>{activeSuit}</span>
                                </div>
                                <div style={{ display:'flex', alignItems:'center', justifyContent:'flex-end', gap:8, textAlign:'right' }}>
                                <span style={{ color: (gameMode === 'online' ? turn === myOnlineSeat : turn === 0) ? '#fbbf24' : 'white', fontSize:14, fontWeight:900 }}>{gameMode === 'pass' ? `${players[turn]?.name || 'Player'}'S TURN` : ((gameMode === 'online' ? turn === myOnlineSeat : turn === 0) ? 'YOUR TURN' : 'WAITING FOR YOUR TURN')}</span>
                                  <span style={{ color:'white', fontSize:18, fontWeight:900 }}>{players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.hand.length || 0}</span>
                                </div>
                              </div>
                    
                              {historyModalOpen && (
                                <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(2,6,23,.94)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
                                  <div style={{ width: 'min(100%, 900px)', maxHeight: '90vh', overflowY: 'auto', background: 'linear-gradient(145deg,#064e3b,#020617)', border: '1px solid #fbbf24', borderRadius: 24, padding: 22, boxShadow: '0 20px 60px rgba(0,0,0,.55)' }}>
                                    <h2 style={{ color: '#fbbf24', marginTop: 0 }}>🃏 Played Cards History</h2>
                                    <p style={{ color: '#d1fae5' }}>Latest cards are shown first, so the most recently played card is at the top.</p>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
                                      {[...playedHistory].reverse().map((entry, i) => (
                                        <div key={`history-modal-${playedHistory.length - 1 - i}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                                          <span style={{ color: '#fbbf24', fontWeight: 800, fontSize: 12 }}>#{playedHistory.length - i}</span>
                                          <PlayingCard card={entry.card} disabled />
                                          <span style={{ background: playerBadgeColor(entry.playerIndex, playerColorSelections), color: '#fff', borderRadius: 999, padding: '4px 10px', fontSize: 12, fontWeight: 900, border: '1px solid rgba(255,255,255,.5)' }}>
                                            {entry.playerIndex < 0 ? '🃏 START' : `${playerEmblem(entry.playerIndex)} ${players[entry.playerIndex]?.name || `Player ${entry.playerIndex + 1}`}`}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                    <button onClick={() => setHistoryModalOpen(false)} style={{ display: 'block', margin: '20px auto 0', padding: '14px 30px', borderRadius: 12, border: 'none', background: '#fbbf24', color: '#111827', fontWeight: 900, cursor: 'pointer' }}>CLOSE HISTORY</button>
                                  </div>
                                </div>
                              )}
                    
                              {/* Suit selection */}
                              {choosingSuit && (
                                <div style={{ ...panelStyle, margin: 0 }}>
                                  <h2 style={{ color: '#fbbf24' }}>Choose a Suit</h2>
                                  <p>Select which suit the next player must follow.</p>
                                  <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
                                    {suits.map((suit) => (
                                      <button key={suit} onClick={() => selectSuit(suit)} style={{ width: 75, height: 75, borderRadius: 14, border: '2px solid white', background: 'white', color: red(suit) ? '#dc2626' : '#111827', fontSize: 42, fontWeight: 'bold', cursor: 'pointer' }}>{suit}</button>
                                    ))}
                                  </div>
                                </div>
                              )}
                    
                              {/* Your turn and hand */}
                              <div className="bj-player-hand" style={{ ...panelStyle, margin: '-18px 0 0 18px', border: 0, borderRadius: 0, background: 'transparent', boxShadow: 'none', position: 'relative', top: -8 }}>
                                <div style={{ textAlign: 'center', fontSize: 48, marginBottom: 4 }}>{gameMode === 'pass' ? ['🛡️','🧙','🥷','🐉','🦸','🧝','🤖','🦊','👑','⚡'][turn % 10] : '⚔️'}</div>

                    
                                <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  {players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.hand.map((card, index) => (
                                    <PlayingCard key={`${card.rank}${card.suit}-${index}`} card={card} onClick={() => playCard(index)} disabled={(gameMode === 'local' && turn !== 0) || !!winner || choosingSuit || handoffCountdown > 0} />
                                  ))}
                                </div>
                    
                                {players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.hand.length === 1 && lastCardGrace && !winner && !choosingSuit && (
                                  <button onClick={callLastCard} disabled={lastCardCalled === (gameMode === 'pass' ? turn : 0) || !lastCardGrace || handoffCountdown > 0} style={{ marginTop: 15, padding: '14px 30px', borderRadius: 12, border: '2px solid white', background: lastCardCalled === (gameMode === 'pass' ? turn : 0) ? '#16a34a' : '#fbbf24', color: '#111827', fontSize: 20, fontWeight: 'bold', cursor: lastCardCalled === (gameMode === 'pass' ? turn : 0) || !lastCardGrace || handoffCountdown > 0 ? 'default' : 'pointer' }}>
                                    {lastCardCalled === (gameMode === 'pass' ? turn : 0) ? '✓ LAST CARD CALLED!' : `📢 CALL LAST CARD! (${lastCardTimer}s)`}
                                  </button>
                                )}
                    
                              </div>
                    
                              {/* Your player avatar and identity */}
                              <div className={`bj-player-identity ${(gameMode === 'pass' ? turn : 0) === turn ? 'bj-active-seat' : ''}`} style={{display:'flex',alignItems:'center',justifyContent:'center',gap:12,flexWrap:'wrap',padding:14,margin:0,borderRadius:0,background:'transparent',border:0,boxShadow:'none'}}>
                                <div style={{width:74,height:74,borderRadius:'50%',background:players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.color || playerColors[profileColor],display:'flex',alignItems:'center',justifyContent:'center',fontSize:46,border:'3px solid white',overflow:'hidden',boxShadow:`0 0 18px ${players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.color || playerColors[profileColor]}`}}>{players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.sketch ? <img src={players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.sketch || ''} alt="Player avatar" style={{width:'100%',height:'100%',objectFit:'cover'}}/> : players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.avatar || profileAvatar}</div>
                                <div style={{textAlign:'left'}}><div style={{fontSize:18,fontWeight:900,color:players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.color || playerColors[profileColor]}}>{players[gameMode === 'online' ? myOnlineSeat : gameMode === 'pass' ? turn : 0]?.name || profileName}</div></div>
                              </div>

                              <button onClick={() => { setStarted(false); setPaused(false); setWinner(null); setChoosingSuit(false); setChosenSuit(null); setSetupStep('home'); setShowHowToPlay(false); setHandoffCountdown(0); }} style={{ alignSelf: 'center', padding: 12, marginTop: 5, borderRadius: 10, cursor: 'pointer' }}>
                                Return to Menu
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }