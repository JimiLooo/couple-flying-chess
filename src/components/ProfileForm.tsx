import { useId, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { AVATARS, AVATAR_FACES, type PlayerIdentity } from '../game/profile';

const animalNames: Record<string, string> = {
  fox: '狐狸',
  cat: '小猫',
  panda: '熊猫',
  frog: '青蛙',
  owl: '猫头鹰',
  rabbit: '兔子',
};
export function Avatar({
  value,
  color,
  size = 36,
}: {
  value: string;
  color?: string;
  size?: number;
}) {
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: size * 0.59, borderColor: color }}
    >
      {value.startsWith('data:') ? (
        <img src={value} alt="自定义头像" />
      ) : (
        <span aria-label={animalNames[value]}>{AVATAR_FACES[value] || '☺'}</span>
      )}
    </span>
  );
}
async function thumbnail(file: File): Promise<string> {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw new Error('请选择 12 MB 以内的 JPG、PNG 或 WebP 图片');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 144;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法处理这张照片');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.fillStyle = '#27222c';
    ctx.fillRect(0, 0, 144, 144);
    ctx.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      144,
      144
    );
    return canvas.toDataURL('image/jpeg', 0.72);
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function IdentityFields({
  value,
  color,
  onChange,
  onPhotoBusy,
  showGender = true,
  onNameBlur,
}: {
  value: PlayerIdentity;
  color: string;
  onChange: (patch: Partial<PlayerIdentity>) => void;
  onPhotoBusy?: (pending: boolean) => void;
  showGender?: boolean;
  onNameBlur?: () => void;
}) {
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const genderGroup = useId();
  return (
    <>
      <div className="profile-name">
        <Avatar value={value.avatar} color={color} size={48} />
        <label>
          昵称
          <input
            maxLength={24}
            value={value.name}
            onChange={(e) => onChange({ name: e.target.value })}
            onBlur={onNameBlur}
            placeholder="怎么称呼你？"
          />
        </label>
      </div>
      {showGender && (
        <fieldset className="gender-picker">
          <legend>性别</legend>
          <div>
            {(['male', 'female'] as const).map((gender) => (
              <label key={gender}>
                <input
                  type="radio"
                  name={genderGroup}
                  value={gender}
                  checked={value.gender === gender}
                  onChange={() => onChange({ gender })}
                />
                {gender === 'male' ? '男' : '女'}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="avatar-picker" aria-label="选择头像">
        {AVATARS.map((key) => (
          <button
            type="button"
            key={key}
            aria-label={`选择${animalNames[key]}头像`}
            aria-pressed={value.avatar === key}
            onClick={() => {
              sequence.current++;
              onPhotoBusy?.(false);
              setError('');
              onChange({ avatar: key });
            }}
          >
            {AVATAR_FACES[key]}
          </button>
        ))}
        <label className="upload" title="从相册选择">
          <ImagePlus size={18} />
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="从相册选择"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const id = ++sequence.current;
              onPhotoBusy?.(true);
              try {
                const avatar = await thumbnail(file);
                if (sequence.current === id) {
                  onChange({ avatar });
                  setError('');
                }
              } catch {
                if (sequence.current === id)
                  setError('照片读取失败，请选择 12 MB 以内的 JPG、PNG 或 WebP 图片。');
              } finally {
                if (sequence.current === id) onPhotoBusy?.(false);
              }
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </>
  );
}
