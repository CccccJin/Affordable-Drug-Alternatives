import { useMediaQuery } from '@mui/material';
import { deviceStore } from './deviceStore';

const setting = deviceStore('chemsearch-reduce-motion', raw => raw === true);

export function useMotionPreference() {
  const system = useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true });
  const { value: paused } = setting.useSnapshot();
  return { system, paused, reduced: system || paused };
}

export const toggleMotion = () => setting.update(paused => !paused);
