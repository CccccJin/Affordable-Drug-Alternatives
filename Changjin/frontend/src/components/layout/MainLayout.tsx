import React from 'react';
import { ThemeProvider, CssBaseline, Box, Button, Container } from '@mui/material';
import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';
import type { RootState } from '../../store/store';
import { createAppTheme } from '../../styles/theme';
import { useMotionPreference } from '../../hooks/useMotionPreference';
import { Header } from './Header';
import { Footer } from './Footer';
import { LoadBoundary } from '../common/LoadBoundary';

interface MainLayoutProps {
  children: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children }) => {
  const themeMode = useSelector((state: RootState) => state.ui.theme);
  const location = useLocation();
  const { reduced } = useMotionPreference();
  React.useLayoutEffect(() => {
    document.documentElement.dataset.motion = reduced ? 'reduced' : 'full';
  }, [reduced]);
  const content = React.useRef<HTMLElement>(null);

  const theme = React.useMemo(() => createAppTheme(themeMode), [themeMode]);
  React.useLayoutEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    document.documentElement.style.colorScheme = themeMode;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.palette.background.default);
  }, [theme, themeMode]);
  const isLanding = location.pathname === '/';
  React.useLayoutEffect(() => {
    const label: Record<string, string> = {
      '/': 'FDA products & structural similarity',
      '/search': 'Compound search',
      '/results': 'Structure results',
      '/alternatives': 'FDA products, ATC & batch review',
      '/history': 'Search history',
    };
    document.title = (label[location.pathname] ?? 'Page not found') + ' · ChemSearch';
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: '100vh',
          position: 'relative',
          isolation: 'isolate',
          overflow: 'clip',
        }}
      >
        {/* Ambient background: soft drifting gradient orbs */}
        <Box
          aria-hidden
          sx={{
            position: 'fixed',
            inset: 0,
            zIndex: -1,
            pointerEvents: 'none',
            overflow: 'hidden',
            '&::before, &::after': {
              content: '""',
              position: 'absolute',
              borderRadius: '50%',
              filter: 'blur(90px)',
              animation: 'gradient-drift 24s ease-in-out infinite',
            },
            '&::before': {
              width: 560,
              height: 560,
              top: -220,
              right: -140,
              background:
                themeMode === 'light'
                  ? 'radial-gradient(circle, rgba(47,143,158,0.16), transparent 65%)'
                  : 'radial-gradient(circle, rgba(47,143,158,0.20), transparent 65%)',
            },
            '&::after': {
              width: 480,
              height: 480,
              bottom: -200,
              left: -160,
              background:
                themeMode === 'light'
                  ? 'radial-gradient(circle, rgba(75,149,138,0.10), transparent 65%)'
                  : 'radial-gradient(circle, rgba(75,149,138,0.14), transparent 65%)',
              animationDelay: '-12s',
            },
          }}
        />

        <Button
          variant="contained"
          aria-controls="main-content"
          onClick={() => {
            window.scrollTo({ top: 0, behavior: 'instant' });
            content.current?.focus({ preventScroll: true });
          }}
          sx={{
            position: 'fixed', zIndex: 'tooltip', left: 12, top: '-100vh',
            transition: 'none', '&:focus': { top: 10 },
          }}
        >
          Skip to content
        </Button>
        <Header />

        <Container
          maxWidth={isLanding ? false : 'lg'}
          disableGutters={isLanding}
          component="main"
          ref={content}
          id="main-content"
          tabIndex={-1}
          sx={{
            flexGrow: 1,
            width: '100%',
            px: isLanding ? 0 : { xs: 2.5, sm: 4 },
            py: isLanding ? 0 : { xs: 2, md: 4 },
          }}
        >
          <LoadBoundary key={location.pathname}>{children}</LoadBoundary>
        </Container>

        <Footer />
      </Box>
    </ThemeProvider>
  );
};
