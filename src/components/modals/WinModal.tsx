import { useEffect, useRef, type ReactNode } from 'react';
import { Crown } from 'lucide-react';
import type { Piece } from '../../game/engine';
import { Avatar } from '../ProfileForm';

interface Props {
  winner: Piece;
  children: ReactNode;
  canRestart: boolean;
  locked: boolean;
  waitMessage: string;
  onRestart: () => void;
  onExit: () => void;
}

export function WinModal({
  winner,
  children,
  canRestart,
  locked,
  waitMessage,
  onRestart,
  onExit,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="win-dialog"
      aria-labelledby="winner-name"
      onCancel={(event) => event.preventDefault()}
    >
      <Crown aria-hidden="true" size={26} />
      <Avatar value={winner.avatar} color={winner.color} size={72} />
      <h2 id="winner-name">{winner.name} 获胜</h2>
      {children}
      {canRestart && waitMessage && <p role="status">{waitMessage}</p>}
      {canRestart ? (
        <button className="primary wide" disabled={locked} onClick={onRestart}>
          再来一局
        </button>
      ) : (
        <p>等待房主开始下一局</p>
      )}
      <button className="secondary wide" onClick={onExit}>
        返回大厅
      </button>
    </dialog>
  );
}
