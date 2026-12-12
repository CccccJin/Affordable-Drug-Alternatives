import { Component, type ReactNode } from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';

interface Props {
  children: ReactNode;
  section?: { message: string; retryLabel: string };
}

/** Keep the navigation usable if a route or optional module fails to render. */
export class LoadBoundary extends Component<Props> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { section } = this.props;
    if (section) {
      return (
        <Alert severity="warning">
          <Stack spacing={1} alignItems="flex-start">
            <Typography variant="body2">{section.message}</Typography>
            <Button variant="outlined" color="inherit" onClick={() => this.setState({ failed: false })}>
              {section.retryLabel}
            </Button>
          </Stack>
        </Alert>
      );
    }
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
