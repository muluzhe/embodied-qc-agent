import Navbar from './components/Navbar';
import Hero from './components/Hero';
import Pipeline from './components/Pipeline';
import Dashboard from './components/Dashboard';
import QuickStart from './components/QuickStart';
import Footer from './components/Footer';

export default function App() {
  return (
    <div className="app-bg">
      <Navbar />
      <main className="relative z-10">
        <Hero />
        <div className="mx-auto h-px max-w-7xl bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />
        <Pipeline />
        <div className="mx-auto h-px max-w-7xl bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />
        <Dashboard />
        <div className="mx-auto h-px max-w-7xl bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />
        <QuickStart />
      </main>
      <Footer />
    </div>
  );
}
