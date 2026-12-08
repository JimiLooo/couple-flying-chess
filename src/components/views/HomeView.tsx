import { Rulebook } from '../GameRules';
import { ArrowRight, BookOpen, DoorOpen, Plus, Users } from 'lucide-react';

export function HomeView({
  resume,
  creating,
  go,
}: {
  resume: boolean;
  creating: boolean;
  go: (view: 'local' | 'create' | 'join' | 'library' | 'match') => void;
}) {
  return (
    <section className="home">
      <header className="home-header">
        <span>
          <img src="/icon.png" alt="" />
          趣味飞行棋
        </span>
        <button className="back" disabled={creating} onClick={() => go('library')}>
          <BookOpen size={17} />
          我的题库
        </button>
      </header>
      <div className="hero">
        <div>
          <p className="eyebrow">一男两女 · 三人桌游</p>
          <h1>趣味飞行棋</h1>
          <p>三人轮流掷骰，每个落点都有一张任务卡。</p>
        </div>
        <div className="hero-dice" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
      {resume && (
        <button className="resume" disabled={creating} onClick={() => go('match')}>
          继续上一次同屏对局 <ArrowRight size={18} />
        </button>
      )}
      <div className="mode-list">
        {[
          { id: 'local', title: '同屏玩', desc: '三人用同一台设备轮流掷骰。', Icon: Users },
          { id: 'create', title: '创建房间', desc: '邀请朋友扫码，在各自手机上玩。', Icon: Plus },
          { id: 'join', title: '加入房间', desc: '输入朋友发来的六位房间号。', Icon: DoorOpen },
        ].map(({ id, title, desc, Icon }) => (
          <button
            key={id}
            className={`mode mode-${id}`}
            disabled={creating}
            aria-label={title}
            onClick={() => go(id as 'local' | 'create' | 'join')}
          >
            <span className="mode-icon">
              <Icon size={23} />
            </span>
            <span className="mode-copy">
              <strong>{id === 'create' && creating ? '正在创建…' : title}</strong>
              <small>{desc}</small>
            </span>
            <ArrowRight size={18} />
          </button>
        ))}
      </div>
      <Rulebook />
    </section>
  );
}
