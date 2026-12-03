import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { URL } from 'node:url';
import { describe, expect, it } from 'vitest';

type RGB = readonly [number, number, number];
const require = createRequire(import.meta.url);
const config = require('../../tailwind.config.cjs') as { theme: { extend: { colors: { ink: Record<string, string>; gray: Record<string, string> } } } };
const tailwindColors = require('tailwindcss/colors') as { green: Record<string, string> };
const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');
const token = (name: string): RGB => {
    const match = css.match(new RegExp('--' + name + ':\\s*(\\d+)\\s+(\\d+)\\s+(\\d+)\\s*;'));
    if (!match) throw new Error('Missing theme token: ' + name);
    return [Number(match[1]), Number(match[2]), Number(match[3])];
};
const hex = (color: string): RGB => [
    parseInt(color.slice(1, 3), 16),
    parseInt(color.slice(3, 5), 16),
    parseInt(color.slice(5, 7), 16),
];
const gray = (shade: string): RGB => hex(config.theme.extend.colors.gray[shade]);
const blend = (foreground: RGB, background: RGB, alpha: number): RGB => [
    foreground[0] * alpha + background[0] * (1 - alpha),
    foreground[1] * alpha + background[1] * (1 - alpha),
    foreground[2] * alpha + background[2] * (1 - alpha),
];
const luminance = (rgb: RGB): number => {
    const linear = rgb.map(value => {
        const srgb = value / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
};
const contrast = (a: RGB, b: RGB) => {
    const values = [luminance(a), luminance(b)];
    return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
};

// White is a conservative backing for the translucent Library: it is the
// brightest possible underlying viewport pixel. These are source-palette
// regressions, not claims about computed desktop styles or rendered screenshots.
const library = blend(gray('900'), [255, 255, 255], 0.95);
const surfaces: [string, RGB][] = [
    ['Environment panel', gray('900')],
    ['Environment search', gray('950')],
    ['Environment hover / import menu', gray('800')],
    ['Environment selected model', blend(hex(tailwindColors.green['900']), gray('900'), 0.2)],
    ['Library over white', library],
    ['Library status bar over white-backed Library', blend(gray('950'), library, 0.8)],
    ['Recovery button hover', gray('700')],
];

describe('editor secondary text contrast', () => {
    it('uses the existing semantic ink-2 token', () => {
        expect(config.theme.extend.colors.ink['2']).toBe('rgb(var(--ink-2) / <alpha-value>)');
    });
    it.each(surfaces)('meets 4.5:1 on %s', (_name, surface) => {
        expect(contrast(token('ink-2'), surface)).toBeGreaterThanOrEqual(4.5);
    });
});
