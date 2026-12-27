import { useMemo } from 'react';
import { loadEffectiveCharacterMap } from '../lib/customJobs';
import { cx } from '../lib/format';
import { Avatar, type AvatarSize } from './Avatar';

export function Lineup({
  ids,
  size = 'sm',
  className,
  showNames = true,
}: {
  ids: string[];
  size?: AvatarSize;
  className?: string;
  showNames?: boolean;
}) {
  const characterMap = useMemo(() => loadEffectiveCharacterMap(), []);
  return (
    <div className={cx('lineup', className)}>
      {ids.map((id, index) => {
        const char = characterMap[id];
        if (!char) {
          return (
            <div className="lineup__slot" key={`${id}-${index}`}>
              <span className={cx('avatar', `avatar--${size}`, 'avatar--missing')}>?</span>
              {showNames && <span className="lineup__name">#{id}</span>}
            </div>
          );
        }
        return (
          <div className="lineup__slot" key={`${id}-${index}`}>
            <Avatar char={char} size={size} />
            {showNames && <span className="lineup__name">{char.name}</span>}
          </div>
        );
      })}
    </div>
  );
}
