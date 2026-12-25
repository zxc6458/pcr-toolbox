import { useMemo } from 'react';
import { Info, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { bosses, sampleScheduleRows } from '../../data/clanbattle';
import type { ScheduleRow } from '../../types';
import { cx } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { showToast } from '../../lib/toast';

interface ScheduleState {
  bossHpWan: Record<string, number>;
  rows: ScheduleRow[];
}

const SCHEDULE_KEY = 'pcr-toolbox:schedule-v1';

function initialBossHp(): Record<string, number> {
  return Object.fromEntries(bosses.map((boss) => [boss.id, boss.hp / 10_000]));
}

function initialState(): ScheduleState {
  return { bossHpWan: initialBossHp(), rows: sampleScheduleRows };
}

function wan(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} 万`;
}

export function ScheduleBoard() {
  const [state, setState] = usePersistentState<ScheduleState>(SCHEDULE_KEY, initialState);

  const plannedByBoss = useMemo(() => {
    const map: Record<string, number> = {};
    for (const boss of bosses) map[boss.id] = 0;
    for (const row of state.rows) {
      const damage = Number.isFinite(row.damageWan) ? row.damageWan : 0;
      map[row.bossId] = (map[row.bossId] ?? 0) + damage;
    }
    return map;
  }, [state.rows]);

  const totalPlanned = useMemo(
    () => state.rows.reduce((sum, row) => sum + (Number.isFinite(row.damageWan) ? row.damageWan : 0), 0),
    [state.rows],
  );

  const killCount = bosses.filter((boss) => {
    const hp = state.bossHpWan[boss.id] ?? 0;
    return (plannedByBoss[boss.id] ?? 0) >= hp && hp > 0;
  }).length;

  const addRow = () => {
    setState((previous) => ({
      ...previous,
      rows: [
        ...previous.rows,
        {
          id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          member: `成员 ${previous.rows.length + 1}`,
          bossId: bosses[0].id,
          damageWan: 200,
          note: '',
        },
      ],
    }));
  };

  const updateRow = (id: string, patch: Partial<ScheduleRow>) => {
    setState((previous) => ({
      ...previous,
      rows: previous.rows.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    }));
  };

  const removeRow = (id: string) => {
    setState((previous) => ({
      ...previous,
      rows: previous.rows.filter((row) => row.id !== id),
    }));
  };

  const resetSample = () => {
    setState(initialState());
    showToast({ title: '已恢复示例排刀', tone: 'success' });
  };

  const clearRows = () => {
    if (!window.confirm('确定清空当前所有排刀吗？此操作不可撤销。')) return;
    setState((previous) => ({ ...previous, rows: [] }));
    showToast({ title: '排刀已清空', tone: 'info' });
  };

  return (
    <div className="tab-panel">
      <div className="card filter-card">
        <div className="schedule-head">
          <div>
            <h2>排刀板</h2>
            <p className="muted">
              按出刀顺序录入「成员 → 目标王 → 预计伤害」，自动汇总每王伤害与击杀情况。Boss 血量为演示数值，可直接修改。
            </p>
          </div>
          <div className="schedule-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={addRow}>
              <Plus size={15} />
              添加一刀
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={resetSample}>
              <RotateCcw size={15} />
              恢复示例
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={clearRows}>
              <Trash2 size={15} />
              清空
            </button>
          </div>
        </div>
        <div className="summary-strip">
          <div>
            <span>总刀数</span>
            <strong>{state.rows.length}</strong>
          </div>
          <div>
            <span>预计总伤害</span>
            <strong>{wan(totalPlanned)}</strong>
          </div>
          <div>
            <span>可击杀 Boss</span>
            <strong>
              {killCount} / {bosses.length}
            </strong>
          </div>
        </div>
      </div>

      <div className="boss-grid">
        {bosses.map((boss) => {
          const hp = state.bossHpWan[boss.id] ?? 0;
          const planned = plannedByBoss[boss.id] ?? 0;
          const pct = hp > 0 ? Math.min(100, (planned / hp) * 100) : 0;
          const diff = planned - hp;
          const killable = hp > 0 && diff >= 0;
          return (
            <article className="card boss-card" key={boss.id}>
              <div className="boss-card__head">
                <h3>{boss.name}</h3>
                <span className={cx('boss-state', killable ? 'is-kill' : 'is-alive')}>
                  {killable ? '可击杀' : '伤害不足'}
                </span>
              </div>
              <label className="field field--inline">
                <span>血量（万）</span>
                <input
                  type="number"
                  min={0}
                  step={10}
                  className="input input--num"
                  value={hp}
                  onChange={(event) =>
                    setState((previous) => ({
                      ...previous,
                      bossHpWan: {
                        ...previous.bossHpWan,
                        [boss.id]: Number(event.target.value) || 0,
                      },
                    }))
                  }
                />
              </label>
              <div className="progress progress--boss">
                <i style={{ width: `${pct}%` }} className={killable ? 'is-kill' : ''} />
              </div>
              <div className="boss-card__meta">
                <span>
                  计划 <strong>{wan(planned)}</strong>
                </span>
                <span>
                  {hp <= 0
                    ? '请先设置血量'
                    : diff > 0
                      ? `溢出 ${wan(diff)}`
                      : diff === 0
                        ? '正好击杀'
                        : `还差 ${wan(-diff)}`}
                </span>
              </div>
            </article>
          );
        })}
      </div>

      <div className="card table-card">
        {state.rows.length === 0 ? (
          <p className="empty">还没有排刀。点上方“添加一刀”开始排。</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table schedule-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>成员</th>
                  <th>目标王</th>
                  <th>预计伤害（万）</th>
                  <th>备注</th>
                  <th aria-label="操作" />
                </tr>
              </thead>
              <tbody>
                {state.rows.map((row, index) => (
                  <tr key={row.id}>
                    <td className="num">{index + 1}</td>
                    <td>
                      <input
                        className="input input--cell"
                        value={row.member}
                        onChange={(event) => updateRow(row.id, { member: event.target.value })}
                        aria-label="成员名"
                      />
                    </td>
                    <td>
                      <select
                        className="select select--cell"
                        value={row.bossId}
                        onChange={(event) => updateRow(row.id, { bossId: event.target.value })}
                        aria-label="目标王"
                      >
                        {bosses.map((boss) => (
                          <option key={boss.id} value={boss.id}>
                            {boss.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        step={10}
                        className="input input--cell input--num"
                        value={row.damageWan}
                        onChange={(event) =>
                          updateRow(row.id, { damageWan: Number(event.target.value) || 0 })
                        }
                        aria-label="预计伤害（万）"
                      />
                    </td>
                    <td>
                      <input
                        className="input input--cell"
                        value={row.note}
                        onChange={(event) => updateRow(row.id, { note: event.target.value })}
                        placeholder="可选"
                        aria-label="备注"
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        onClick={() => removeRow(row.id)}
                        aria-label={`删除 ${row.member} 的刀`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="calc-note">
        <Info size={14} />
        排刀数据只保存在当前浏览器（localStorage），清理浏览器数据会丢失。
      </p>
    </div>
  );
}
