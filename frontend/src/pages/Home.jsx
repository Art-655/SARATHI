import Hero from '../components/features/Hero';
import Stats from '../components/features/Stats';
import HowItWorks from '../components/features/HowItWorks';
import MapTeaser from '../components/features/MapTeaser';

export default function Home() {
  return (
    <main className="flex flex-col grow">
      <Hero />
      <Stats />
      <HowItWorks />
      <MapTeaser />
    </main>
  );
}
