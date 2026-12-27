import { useState } from 'react';
import { Globe, Upload } from 'lucide-react';
import { Modal } from './Modal';
import { importJobsFromUrl, parseImportedJobs } from '../lib/customJobs';
import { showToast } from '../lib/toast';
import type { ClanJob } from '../types';

export function ImportJobsModal({
  open,
  onClose,
  existingCount,
  onImported,
  onClear,
}: {
  open: boolean;
  onClose: () => void;
  existingCount: number;
  onImported: (jobs: ClanJob[]) => void;
  onClear: () => void;
}) {
  const [urlInput, setUrlInput] = useState('https://www.caimogu.cc/gzlj.html');
  const [urlBusy, setUrlBusy] = useState(false);
  const [textInput, setTextInput] = useState('');

  async function handleUrlImport(): Promise<void> {
    setUrlBusy(true);
    try {
      const jobs = await importJobsFromUrl(urlInput);
      if (jobs.length === 0) {
        showToast({
          title: '未解析到作业',
          message: '该网页未返回可用的公会战作业数据，请检查链接或改用文本导入。',
          tone: 'warn',
        });
        return;
      }
      onImported(jobs);
      onClose();
      showToast({ title: `已从网页导入 ${jobs.length} 条作业`, tone: 'success' });
    } catch (err) {
      showToast({
        title: '网页导入失败',
        message: err instanceof Error ? err.message : '请求或解析失败',
        tone: 'warn',
      });
    } finally {
      setUrlBusy(false);
    }
  }

  function handleTextImport(): void {
    try {
      const jobs = parseImportedJobs(textInput);
      if (jobs.length === 0) {
        showToast({
          title: '未解析到有效作业',
          message: '请粘贴 JSON 数组，或每行一条（如：1王 D面 物理 42000w 1346,1812,1295,1330,1351 自动）。',
          tone: 'warn',
        });
        return;
      }
      onImported(jobs);
      setTextInput('');
      onClose();
      showToast({ title: `已导入 ${jobs.length} 条作业`, tone: 'success' });
    } catch (err) {
      showToast({
        title: '导入作业失败',
        message: err instanceof Error ? err.message : '格式解析出错',
        tone: 'warn',
      });
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="导入公会战作业" wide>
      <div className="account-login-form" style={{ gap: 16 }}>
        <section className="account-login-form">
          <strong style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Globe size={16} />
            从网页 / 链接导入
          </strong>
          <p className="account-hint" style={{ margin: 0 }}>
            支持直接填入踩蘑菇作业网（<code>https://www.caimogu.cc/gzlj.html</code>）或任意 JSON/文本链接；
            手机 APK 内可无跨域限制直接抓取。
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: 1, minWidth: 220 }}
              type="url"
              value={urlInput}
              onChange={(event) => setUrlInput(event.target.value)}
              placeholder="https://www.caimogu.cc/gzlj.html 或 JSON 链接"
              disabled={urlBusy}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={urlBusy || !urlInput.trim()}
              onClick={() => void handleUrlImport()}
            >
              {urlBusy ? '正在读取网页…' : '从网页导入'}
            </button>
          </div>
        </section>

        <hr style={{ border: 0, borderTop: '1px dashed var(--line)', margin: '2px 0' }} />

        <section className="account-login-form">
          <strong style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Upload size={16} />
            粘贴 JSON / 文本导入
          </strong>
          <p className="account-hint" style={{ margin: 0 }}>
            支持粘贴 JSON（<code>ClanJob[]</code>）或逐行文本（每行一条，用 4 位角色 ID）。数据仅保存在本机。
          </p>
          <textarea
            className="input"
            rows={6}
            value={textInput}
            onChange={(event) => setTextInput(event.target.value)}
            placeholder={'1王 D面 物理 42000w 1346,1812,1295,1330,1351 自动\n2王 D面 魔法 38000w 1071,1295,1330,1351,1043 半自动'}
          />
          <div className="account-login-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!textInput.trim()}
              onClick={handleTextImport}
            >
              确认文本导入
            </button>
            {existingCount > 0 ? (
              <button type="button" className="btn btn-soft btn-sm" onClick={onClear}>
                清空已导入 ({existingCount})
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </Modal>
  );
}
