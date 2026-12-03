import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Component, type ReactNode } from 'react';
import ChunkErrorBoundary, { isChunkLoadError } from './ChunkErrorBoundary';

// SPEC-design-system-v2-migration R3 (#869 review) — `fallback` stands in for a
// control whose chunk didn't load, and only for that: any other error goes on
// to the next boundary up, as it would without this one.
class Outer extends Component<{ children: ReactNode }, { error?: string }> {
  state: { error?: string } = {};
  static getDerivedStateFromError(e: Error) {
    return { error: e.message };
  }
  render() {
    return this.state.error ? <p>outer caught: {this.state.error}</p> : this.props.children;
  }
}
function Throws({ error }: { error: Error }): ReactNode {
  throw error;
}

describe('ChunkErrorBoundary fallback', () => {
  it('knows a failed dynamic import in the three engines', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/UserMenu-x.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
  });

  it('shows the fallback for a chunk that failed to load', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ChunkErrorBoundary fallback={<span>reload</span>}>
        <Throws error={new TypeError('Failed to fetch dynamically imported module: /x.js')} />
      </ChunkErrorBoundary>,
    );
    expect(screen.getByText('reload')).toBeInTheDocument();
  });

  it('passes any other error up instead of hiding it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <Outer>
        <ChunkErrorBoundary fallback={<span>reload</span>}>
          <Throws error={new Error('a real bug')} />
        </ChunkErrorBoundary>
      </Outer>,
    );
    expect(screen.queryByText('reload')).toBeNull();
    expect(screen.getByText('outer caught: a real bug')).toBeInTheDocument();
  });
});
