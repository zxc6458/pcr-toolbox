import type { Character } from '../types';
import { cx } from '../lib/format';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export function Avatar({
  char,
  size = 'md',
  className,
}: {
  char: Character;
  size?: AvatarSize;
  className?: string;
}) {
  return (
    <span
      className={cx('avatar', `avatar--${size}`, className)}
      style={{ background: `linear-gradient(140deg, ${char.avatar[0]}, ${char.avatar[1]})` }}
      role="img"
      aria-label={char.name}
      title={char.name}
    >
      <span className="avatar__glyph">{char.name.slice(0, 1)}</span>
    </span>
  );
}
