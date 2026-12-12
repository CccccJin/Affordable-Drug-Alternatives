import { Component, type ReactNode } from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

export function SectionUnavailable({ children }: { children: ReactNode }) {
  return (
    <Alert severity="warning" action={
      <Button color="inherit" size="small" onClick={() => window.location.reload()}>Reload page</Button>
    }>
      {children}
    </Alert>
  );
}

/** Keep the navigation usable if a route or optional module fails to render. */
export class LoadBoundary extends Component<Props> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <Stack role="alert" spacing={2} alignItems="flex-start"
        sx={{ py: 8, px: 2, mx: 'auto', maxWidth: '60ch' }}>
        <Typography component="h1" variant="h4" fontWeight={700}>This page could not load</Typography>
        <Typography color="text.secondary">
          Check your connection and reload this link. You can also open another section from the menu.
        </Typography>
        <Button variant="contained" onClick={() => window.location.reload()}>Reload page</Button>
      </Stack>
    );
  }
}
