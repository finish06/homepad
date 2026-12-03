import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Segment } from './segment';

// SPEC-design-system-v2-migration R7 (#876 review) — Enter picks the focused
// option, as homepad's segmented buttons did (a Base UI radio takes Space).
describe('Segment', () => {
  it('Enter on an option selects it', () => {
    const onValueChange = vi.fn();
    render(
      <Segment
        label="Density"
        value="large"
        onValueChange={onValueChange}
        options={[
          { value: 'large', label: 'Large' },
          { value: 'compact', label: 'Compact' },
        ]}
      />,
    );
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Compact' }), { key: 'Enter' });
    expect(onValueChange).toHaveBeenCalledWith('compact');
  });
  it('Enter on the chosen option changes nothing', () => {
    const onValueChange = vi.fn();
    render(<Segment label="U" value="c" onValueChange={onValueChange} options={[{ value: 'c', label: '°C' }, { value: 'f', label: '°F' }]} />);
    fireEvent.keyDown(screen.getByRole('radio', { name: '°C' }), { key: 'Enter' });
    expect(onValueChange).not.toHaveBeenCalled();
  });
});
