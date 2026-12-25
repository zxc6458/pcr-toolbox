import { useMemo, useState } from 'react';
import { Copy, Info, Plus, Trash2 } from 'lucide-react';
import { clanTimelines } from '../../data/clanbattle';
import { characterMap } from '../../data/characters';
import type { ClanTimeline, TimelineEntry } from '../../types';
import { Avatar } from '../../components/Avatar';
import { Lineup } from '../../components/Lineup';
import { cx } from '../../lib/format';
import { formatTimelineTime } from '../../lib/date';
import { showToast } from '../../lib/toast';
import { usePersistentState } from '../../lib/usePersistentState';

const CUSTOM_KEY = 'pcr-toolbox:timelines-v1';

type TimelineUpdater = (timeline: ClanTimeline) => ClanTimeline;

function TemplateView({
  timeline,
  onDuplicate,
}: {
  timeline: ClanTimeline;
  onDuplicate: () => void;
}) {
  const entries = [...timeline.entries].sort((a, b) => a.time - b.time);
  return (
    <>
      <div className="tl-head">
        <div>
          <span className="eyebrow">TIMELINE TEMPLATE</span>
          <h2>{timeline.title}</h2>
          <p className="muted">目标：{timeline.boss}</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onDuplicate}>
          <Copy size={15} />
          复制为新轴表
        </button>
      </div>
      <div className="tl-team">
        <Lineup ids={timeline.team} size="md" />
      </div>
      <p className="tl-notes">{timeline.notes}</p>
      <ol className="tl-axis">
        {entries.map((entry, index) => {
          const char = characterMap[entry.charId];
          return (
            <li key={`${entry.time}-${index}`} className="tl-node">
              <span className="tl-node__time">{formatTimelineTime(entry.time)}</span>
              <span className="tl-node__dot" />
              <div className="tl-node__body">
                {char && <Avatar char={char} size="xs" />}
                <span className="tl-node__char">{char?.name ?? entry.charId}</span>
                <span className="tl-node__action">{entry.action}</span>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="calc-note">
        <Info size={14} />
        时间为战斗内秒数（mm:ss），示例数值，实际请结合队伍与 Boss 机制调整。
      </p>
    </>
  );
}

function CustomEditor({
  timeline,
  onChange,
  onDelete,
  onAddEntry,
  onUpdateEntry,
}: {
  timeline: ClanTimeline;
  onChange: (updater: TimelineUpdater) => void;
  onDelete: () => void;
  onAddEntry: () => void;
  onUpdateEntry: (index: number, patch: Partial<TimelineEntry>) => void;
}) {
  return (
    <>
      <div className="tl-head">
        <div className="tl-edit-title">
          <label className="field">
            <span>轴表标题</span>
            <input
              className="input"
              value={timeline.title}
              onChange={(event) =>
                onChange((current) => ({ ...current, title: event.target.value }))
              }
            />
          </label>
          <label className="field">
            <span>目标 Boss</span>
            <input
              className="input"
              value={timeline.boss}
              onChange={(event) =>
                onChange((current) => ({ ...current, boss: event.target.value }))
              }
            />
          </label>
        </div>
        <button type="button" className="btn btn-soft btn-sm" onClick={onDelete}>
          <Trash2 size={15} />
          删除
        </button>
      </div>

      <div className="tl-team">
        <Lineup ids={timeline.team} size="md" />
      </div>

      <label className="field">
        <span>备注</span>
        <textarea
          className="input textarea"
          rows={2}
          value={timeline.notes}
          onChange={(event) =>
            onChange((current) => ({ ...current, notes: event.target.value }))
          }
        />
      </label>

      <div className="table-wrap">
        <table className="data-table custom-timeline">
          <thead>
            <tr>
              <th>时间（秒）</th>
              <th>角色</th>
              <th>操作</th>
              <th aria-label="操作" />
            </tr>
          </thead>
          <tbody>
            {timeline.entries.map((entry, index) => (
              <tr key={index}>
                <td>
                  <input
                    type="number"
                    min={0}
                    className="input input--cell input--num"
                    value={entry.time}
                    onChange={(event) =>
                      onUpdateEntry(index, { time: Number(event.target.value) || 0 })
                    }
                    aria-label="时间（秒）"
                  />
                </td>
                <td>
                  <select
                    className="select select--cell"
                    value={entry.charId}
                    onChange={(event) => onUpdateEntry(index, { charId: event.target.value })}
                    aria-label="角色"
                  >
                    {timeline.team.map((id) => (
                      <option key={id} value={id}>
                        {characterMap[id]?.name ?? id}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    className="input input--cell"
                    value={entry.action}
                    onChange={(event) => onUpdateEntry(index, { action: event.target.value })}
                    aria-label="操作说明"
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    aria-label="删除节点"
                    onClick={() =>
                      onChange((current) => ({
                        ...current,
                        entries: current.entries.filter((_, entryIndex) => entryIndex !== index),
                      }))
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <button type="button" className="btn btn-primary btn-sm" onClick={onAddEntry}>
        <Plus size={15} />
        添加节点
      </button>
    </>
  );
}

export function TimelineBoard() {
  const [customs, setCustoms] = usePersistentState<ClanTimeline[]>(CUSTOM_KEY, []);
  const all = useMemo(() => [...clanTimelines, ...customs], [customs]);
  const [activeId, setActiveId] = useState<string>(clanTimelines[0].id);
  const active = all.find((timeline) => timeline.id === activeId) ?? all[0];

  const updateCustom = (id: string, updater: TimelineUpdater) => {
    setCustoms((previous) =>
      previous.map((timeline) => (timeline.id === id ? updater(timeline) : timeline)),
    );
  };

  const duplicate = (template: ClanTimeline) => {
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const copy: ClanTimeline = {
      ...template,
      id,
      title: `${template.title.replace(/（示例）$/, '')} · 我的轴`,
      entries: template.entries.map((entry) => ({ ...entry })),
      custom: true,
    };
    setCustoms((previous) => [...previous, copy]);
    setActiveId(id);
    showToast({
      title: '已复制为新轴表',
      message: '现在可以编辑标题、备注和每个节点。',
      tone: 'success',
    });
  };

  const removeCustom = (id: string) => {
    if (!window.confirm('确定删除这个自定义轴表吗？')) return;
    setCustoms((previous) => previous.filter((timeline) => timeline.id !== id));
    if (activeId === id) setActiveId(clanTimelines[0].id);
    showToast({ title: '自定义轴表已删除', tone: 'info' });
  };

  const addEntry = (timeline: ClanTimeline): ClanTimeline => {
    const last = timeline.entries[timeline.entries.length - 1];
    return {
      ...timeline,
      entries: [
        ...timeline.entries,
        {
          time: last ? last.time + 15 : 15,
          charId: timeline.team[0] ?? '',
          action: '新操作',
        },
      ],
    };
  };

  return (
    <div className="tab-panel">
      <div className="tl-layout">
        <aside className="card tl-side">
          <div className="card-section-head">
            <h2>轴表列表</h2>
          </div>
          <ul className="tl-list">
            {clanTimelines.map((timeline) => (
              <li key={timeline.id}>
                <button
                  type="button"
                  className={cx('tl-item', activeId === timeline.id && 'is-active')}
                  onClick={() => setActiveId(timeline.id)}
                >
                  <span>{timeline.title}</span>
                  <small>{timeline.boss}</small>
                </button>
              </li>
            ))}
            {customs.map((timeline) => (
              <li key={timeline.id}>
                <button
                  type="button"
                  className={cx('tl-item', activeId === timeline.id && 'is-active')}
                  onClick={() => setActiveId(timeline.id)}
                >
                  <span>{timeline.title}</span>
                  <small>自定义 · {timeline.boss}</small>
                </button>
              </li>
            ))}
          </ul>
          <p className="calc-note">
            <Info size={14} />
            示例轴表点击“复制为新轴表”后可编辑；自定义轴表保存在本机浏览器。
          </p>
        </aside>

        <section className="card tl-main">
          {active ? (
            active.custom ? (
              <CustomEditor
                timeline={active}
                onChange={(updater) => updateCustom(active.id, updater)}
                onDelete={() => removeCustom(active.id)}
                onAddEntry={() => updateCustom(active.id, addEntry)}
                onUpdateEntry={(index, patch) =>
                  updateCustom(active.id, (current) => ({
                    ...current,
                    entries: current.entries.map((entry, entryIndex) =>
                      entryIndex === index ? { ...entry, ...patch } : entry,
                    ),
                  }))
                }
              />
            ) : (
              <TemplateView timeline={active} onDuplicate={() => duplicate(active)} />
            )
          ) : (
            <p className="muted">暂无轴表。</p>
          )}
        </section>
      </div>
    </div>
  );
}
