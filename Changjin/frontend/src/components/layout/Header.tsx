import React from 'react';
import {
  AppBar,
  Toolbar,
  Typography,
  Button,
  Box,
  Container,
  IconButton,
  Tooltip,
  useTheme,
  useMediaQuery,
  alpha,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import HistoryIcon from '@mui/icons-material/History';
import RecordsIcon from '@mui/icons-material/FactCheckOutlined';
import DarkModeIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeIcon from '@mui/icons-material/LightModeOutlined';
import { Link, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../../store/store';
import { rememberTheme, setTheme } from '../../store/slices/uiSlice';
import { brand } from '../../styles/theme';

const sections = [
  { path: '/alternatives', label: 'FDA lookup', icon: RecordsIcon },
  { path: '/search', label: 'Structures', icon: SearchIcon },
  { path: '/history', label: 'History', icon: HistoryIcon },
];

const BrandMark: React.FC = () => (
  <Box
    aria-hidden
    sx={{
      width: 32,
      height: 32,
      borderRadius: '9px',
      background: brand.gradient,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      boxShadow: '0 2px 8px rgba(99,102,241,0.35)',
    }}
  >
    <svg width="18" height="18" viewBox="0 0 32 32" fill="none">
      <circle cx="12" cy="12" r="3.2" stroke="#fff" strokeWidth="2.4" />
      <circle cx="21" cy="20" r="3.2" stroke="#fff" strokeWidth="2.4" />
      <line
        x1="14.3"
        y1="14.3"
        x2="18.7"
        y2="17.7"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  </Box>
);

export const Header: React.FC = () => {
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down(680));
  const location = useLocation();
  const isLanding = location.pathname === '/';
  const dispatch = useDispatch();
  const themeMode = useSelector((state: RootState) => state.ui.theme);
  const [scrolled, setScrolled] = React.useState(false);

  React.useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 24);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const isLight = themeMode === 'light';
  const activeSection = location.pathname === '/results' ? '/search' : location.pathname;

  const navButtonSx = (active: boolean) => ({
    borderRadius: 999,
    px: { xs: 0.8, sm: 1.5 },
    minWidth: 0,
    minHeight: 40,
    whiteSpace: 'nowrap',
    textTransform: 'none' as const,
    fontWeight: 600,
    fontSize: { xs: 'clamp(0.75rem, 3.35vw, 0.875rem)', sm: '0.875rem' },
    color: active ? 'text.primary' : 'text.secondary',
    backgroundColor: active
      ? alpha(theme.palette.primary.main, isLight ? 0.08 : 0.18)
      : 'transparent',
    '&:hover': {
      backgroundColor: alpha(theme.palette.primary.main, isLight ? 0.06 : 0.14),
      color: 'text.primary',
    },
  });

  return (
    <AppBar
      position="sticky"
      elevation={0}
      color="transparent"
      data-scrolled={scrolled}
      sx={{
        backdropFilter: scrolled ? 'blur(16px) saturate(1.35)' : 'none',
        WebkitBackdropFilter: scrolled ? 'blur(16px) saturate(1.35)' : 'none',
        backgroundImage: 'none',
        backgroundColor: scrolled
          ? isLight
            ? 'rgba(247,247,245,0.78)'
            : 'rgba(14,14,18,0.76)'
          : 'transparent',
        borderBottom: '1px solid',
        borderColor: scrolled ? theme.palette.divider : 'transparent',
        boxShadow: scrolled ? `0 4px 20px ${alpha('#000', isLight ? 0.04 : 0.16)}` : 'none',
        transition:
          'background-color 240ms ease, border-color 240ms ease, box-shadow 240ms ease, backdrop-filter 240ms ease',
        '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
      }}
    >
      <Container
        maxWidth={isLanding ? false : 'lg'}
        disableGutters
        sx={{ px: { xs: 1.25, sm: 3, md: 4 } }}
      >
        <Toolbar disableGutters sx={{ minHeight: { xs: 56, md: 68 }, gap: { xs: 0.25, sm: 1.5 } }}>
          <Box
            component={Link}
            to="/"
            aria-label={compact ? 'ChemSearch home' : undefined}
            aria-current={isLanding ? 'page' : undefined}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.25,
              mr: 'auto',
              textDecoration: 'none',
            }}
          >
            <BrandMark />
            <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
              <Typography
                variant="subtitle1"
                component="span"
                sx={{
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  color: 'text.primary',
                  lineHeight: 1.1,
                  display: 'block',
                }}
              >
                ChemSearch
              </Typography>
              <Typography
                variant="caption"
                aria-hidden="true"
                sx={{ color: 'text.secondary', lineHeight: 1, display: 'block' }}
              >
                Drug reference
              </Typography>
            </Box>
          </Box>

          {/* Navigation */}
          <Box component="nav" aria-label="Main" sx={{ display: 'flex', gap: { xs: 0, sm: 0.5 } }}>
            {sections.map(({ path, label, icon: Icon }) => (
              <Button
                component={Link}
                key={path}
                to={path}
                startIcon={!compact ? <Icon fontSize="small" /> : undefined}
                aria-current={activeSection === path ? 'page' : undefined}
                sx={navButtonSx(activeSection === path)}
              >
                {label}
              </Button>
            ))}
          </Box>
          <Tooltip
            title={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
            slotProps={{ popper: { disablePortal: true } }}
          >
            <IconButton
              aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
              onClick={() => {
                const next = isLight ? 'dark' : 'light';
                dispatch(setTheme(next));
                rememberTheme(next);
              }}
              sx={{ color: 'text.secondary', p: { xs: 0.8, sm: 1 } }}
            >
              {isLight ? <DarkModeIcon fontSize="small" /> : <LightModeIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          {isLanding && (
            <Box
              id="narrative-header-controls"
              sx={{ flexShrink: 0, '&:empty': { display: 'none' } }}
            />
          )}
        </Toolbar>
      </Container>
    </AppBar>
  );
};
