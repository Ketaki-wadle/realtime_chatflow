import { render, screen } from '@testing-library/react';

import App from './App';

test('renders the room creation action', () => {
  render(<App />);
  expect(screen.getByRole('button', { name: /create room/i })).toBeInTheDocument();
});
