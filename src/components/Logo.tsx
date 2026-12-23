import logoUrl from '@/assets/logo.png';

export default function Logo({ size = 34 }: { size?: number }) {
  return <img src={logoUrl} alt="PQS" width={size} height={size} style={{ width: size, height: size, objectFit: 'contain' }} />;
}
