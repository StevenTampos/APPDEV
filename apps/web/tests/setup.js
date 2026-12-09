import '@testing-library/jest-dom/vitest';
import { createElement } from 'react';
import { vi } from 'vitest';

vi.mock('qrcode.react', () => ({
  QRCodeCanvas: ({ value, size }) => createElement('canvas', { role: 'img', 'aria-label': `QR code for ${value}`, 'data-value': value, width: size, height: size }),
}));
