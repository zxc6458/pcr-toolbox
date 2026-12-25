import { useState } from 'react';
import { BookOpen, ListChecks, Timer } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Tabs } from '../components/Tabs';
import { JobsTab } from './clan/JobsTab';
import { ScheduleBoard } from './clan/ScheduleBoard';
import { TimelineBoard } from './clan/TimelineBoard';

type TabId = 'jobs' | 'schedule' | 'timeline';

export function ClanBattlePage() {
  const [tab, setTab] = useState<TabId>('jobs');

  return (
    <div className="page">
      <PageHeader
        eyebrow="CLAN BATTLE"
        title="公会战工具"
        desc="作业表数据来自踩蘑菇作业网（最新一期）；排刀板、轴表与示例排刀为演示数据，排刀和自定义轴保存在本机浏览器。"
      />

      <Tabs
        items={[
          { id: 'jobs', label: '作业表', icon: <BookOpen size={15} /> },
          { id: 'schedule', label: '排刀板', icon: <ListChecks size={15} /> },
          { id: 'timeline', label: '轴表', icon: <Timer size={15} /> },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'jobs' && <JobsTab />}
      {tab === 'schedule' && <ScheduleBoard />}
      {tab === 'timeline' && <TimelineBoard />}
    </div>
  );
}
