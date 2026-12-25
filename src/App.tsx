import { HashRouter, MemoryRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { CalendarPage } from './pages/CalendarPage';
import { CharactersPage } from './pages/CharactersPage';
import { CalculatorPage } from './pages/CalculatorPage';
import { ClanBattlePage } from './pages/ClanBattlePage';
import { PersonalCenterPage } from './pages/PersonalCenterPage';

const appRoutes = (
  <Routes>
    <Route element={<Layout />}>
      <Route path="/" element={<HomePage />} />
      <Route path="/calendar" element={<CalendarPage />} />
      <Route path="/characters" element={<CharactersPage />} />
      <Route path="/calculator" element={<CalculatorPage />} />
      <Route path="/clanbattle" element={<ClanBattlePage />} />
      <Route path="/me" element={<PersonalCenterPage />} />
      <Route path="*" element={<HomePage />} />
    </Route>
  </Routes>
);

export default function App() {
  const embed = import.meta.env.VITE_EMBED === '1';
  if (embed) {
    // 嵌入 MaiBot 插件 WebUI（srcdoc iframe）时避免依赖 URL/History。
    return <MemoryRouter initialEntries={['/']}>{appRoutes}</MemoryRouter>;
  }
  return <HashRouter>{appRoutes}</HashRouter>;
}
