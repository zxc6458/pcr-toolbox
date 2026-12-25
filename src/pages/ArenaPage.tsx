import { ExternalLink, Swords } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';

export function ArenaPage() {
  return (
    <div className="page">
      <PageHeader
        eyebrow="ARENA"
        title="竞技场查询"
        desc="查防守队解法与盲打阵容；数据查询由第三方站点 PCRDFans 提供。"
      />

      <section className="card">
        <div className="section-head">
          <div>
            <h2>去 PCRDFans 查询竞技场</h2>
            <p>防守队反查、盲打阵容与玩家提交的对阵数据</p>
          </div>
        </div>
        <p className="muted">
          PCRDFans 是公主连结竞技场数据查询站。点击下方按钮会在新窗口打开它的「竞技场查询」页面，
          数据与实际可用性由对方站点提供。
        </p>
        <a
          className="btn btn-primary"
          href="https://www.pcrdfans.com/battle"
          target="_blank"
          rel="noreferrer"
        >
          <Swords size={17} />
          打开 PCRDFans 竞技场
          <ExternalLink size={15} />
        </a>
      </section>
    </div>
  );
}
