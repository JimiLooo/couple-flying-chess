import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ChevronLeft, Copy } from 'lucide-react';
import { SEAT_COUNT } from '../../game/trio';
import type { Room, RoomCommand, Seat } from '../../hooks/useRoom';
import { Avatar, IdentityFields } from '../ProfileForm';

function Invitation({ code }: { code: string }) {
  const [origins, setOrigins] = useState([location.origin]);
  const [origin, setOrigin] = useState(location.origin);
  const [copied, setCopied] = useState(false);
  const local = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(location.hostname);
  useEffect(() => {
    if (!local) return;
    const abort = new AbortController();
    fetch('/api/lan', { signal: abort.signal })
      .then((r) => r.json())
      .then((body: { origins?: string[] }) => {
        if (abort.signal.aborted) return;
        const choices = body.origins?.filter((s) => /^https?:\/\//.test(s));
        if (choices?.length) {
          setOrigins(choices);
          setOrigin(choices[0]);
        }
      })
      .catch(() => {});
    return () => abort.abort();
  }, [local]);
  const link = new URL('/', origin);
  link.searchParams.set('room', code);
  return (
    <div className="invite">
      <div className="qr" aria-label="邀请二维码">
        <QRCodeSVG value={link.href} size={100} marginSize={2} />
      </div>
      <div className="invite-copy">
        <p className="eyebrow">房间号</p>
        <strong data-testid="room-code">{code}</strong>
        <span>扫码或输入房间号加入</span>
      </div>
      <div className="invite-link">
        {origins.length > 1 && (
          <label>
            邀请地址
            <select value={origin} onChange={(e) => setOrigin(e.target.value)}>
              {origins.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        )}
        <label className="sr-only" htmlFor="invitation">
          房间邀请链接
        </label>
        <input id="invitation" value={link.href} readOnly onFocus={(e) => e.target.select()} />
        <button
          className="secondary"
          onClick={async () => {
            const input = document.getElementById('invitation') as HTMLInputElement;
            input.focus();
            input.select();
            try {
              if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(link.href);
              else if (!document.execCommand('copy')) return;
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          <Copy size={14} />
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      {local && origin === location.origin && (
        <small>手机加入时，请在主机局域网地址下打开此页。</small>
      )}
    </div>
  );
}
type Send = (command: RoomCommand) => void;

function LobbyProfile({ seat, disabled, send, flush, onPhotoBusy }: {
  seat: Seat;
  disabled: boolean;
  send: Send;
  flush: () => void;
  onPhotoBusy: (pending: boolean) => void;
}) {
  const [draftName, setDraftName] = useState<string | null>(null);
  useEffect(() => {
    setDraftName((draft) => draft === seat.name ? null : draft);
  }, [seat.name]);
  return (
    <fieldset className="profile-form" disabled={disabled}>
      <IdentityFields
        value={{ ...seat, name: draftName ?? seat.name }}
        color={seat.color}
        showGender={false}
        onChange={({ name, avatar }) => {
          if (name !== undefined) {
            setDraftName(name);
            if (name.trim()) send({ op: 'profile', seatId: seat.id, profile: { name: name.trim() } });
          }
          if (avatar !== undefined) send({ op: 'profile', seatId: seat.id, profile: { avatar } });
        }}
        onNameBlur={() => { flush(); setDraftName(null); }}
        onPhotoBusy={onPhotoBusy}
      />
    </fieldset>
  );
}

export function Lobby({ room, self, busy, exit, send, flushProfiles }: {
  room: Room;
  self: string;
  busy: boolean;
  exit: () => void;
  send: Send;
  flushProfiles: () => void;
}) {
  const [processingPhotos, setProcessingPhotos] = useState<Set<string>>(() => new Set());
  const host = room.hostId === self;
  const online = room.seats.filter((s) => s.online).length;
  const processing = room.seats.some((s) => processingPhotos.has(s.id));
  return (
    <section>
      <header className="page-bar">
        <button className="back" onClick={exit}>
          <ChevronLeft size={18} />
          离开房间
        </button>
        <span>三人房间</span>
      </header>
      <h1 className="page-title">等候室</h1>
      <Invitation code={room.code} />
      <section className="lobby-panels" aria-label="房间成员">
        <div className="section-title">
          <h2>房间成员</h2>
          <span aria-live="polite">{online} / {SEAT_COUNT} 人在线</span>
        </div>
        {room.seats.map((seat, i) => (
          <section className="profile-card" key={seat.id} aria-label={`座位 ${i + 1}`}>
            <div className="section-title">
              <h3>{seat.id === room.hostId ? '房主' : '成员'}{seat.id === self && ' · 我'}</h3>
              {!seat.online && <span>离线</span>}
            </div>
            {host || seat.id === self ? (
              <LobbyProfile
                seat={seat} disabled={busy} send={send} flush={flushProfiles}
                onPhotoBusy={(pending) => setProcessingPhotos((previous) => {
                  const next = new Set(previous);
                  if (pending) next.add(seat.id);
                  else next.delete(seat.id);
                  return next;
                })}
              />
            ) : (
              <div className="profile-name">
                <Avatar value={seat.avatar} color={seat.color} size={44} />
                <strong className="member-name">{seat.name}</strong>
              </div>
            )}
          </section>
        ))}
        {host && (
          <button className="primary wide" disabled={busy || processing || online !== SEAT_COUNT}
            onClick={() => send({ op: 'start' })}>
            开始游戏
          </button>
        )}
      </section>
    </section>
  );
}
