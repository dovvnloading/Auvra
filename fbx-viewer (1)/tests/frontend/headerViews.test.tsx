import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../context/SceneContext', () => ({
  useScene: () => ({
    isLoading: false,
    projectStatus: { projectId: 'p', name: 'Demo', dirty: false, readOnly: false, recentProjects: [], recoveryPoints: [], recoveryAvailable: false },
  }),
}));
vi.mock('../../components/UI/NewProjectMenu', () => ({ NewProjectMenu: () => null }));
vi.mock('../../components/Settings/SettingsModal', () => ({ SettingsModal: () => null }));
vi.mock('../../components/Settings/GameSettingsPanel', () => ({ GameSettingsPanel: () => null }));
vi.mock('../../components/Settings/LocalizationPanel', () => ({ LocalizationPanel: () => null }));

import { Header } from '../../components/UI/Header';

const TAB_WIDTH = 40;

/** Lays the header out as a window too narrow for even the icon-only tabs. */
const narrowWindow = (room: number) => {
  const isStrip = (element: HTMLElement) => element.getAttribute('aria-label') === 'Editor views';
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return isStrip(this) ? room : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return isStrip(this) ? TAB_WIDTH * 10 : 2000;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    const tabs = [...(this.parentElement?.children ?? [])];
    return this.parentElement && isStrip(this.parentElement) ? tabs.indexOf(this) * TAB_WIDTH : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(TAB_WIDTH);
  const scrolled = new WeakMap<Element, number>();
  vi.spyOn(Element.prototype, 'scrollLeft', 'get').mockImplementation(function (this: Element) {
    return scrolled.get(this) ?? 0;
  });
  vi.spyOn(Element.prototype, 'scrollLeft', 'set').mockImplementation(function (this: Element, value: number) {
    scrolled.set(this, value);
  });
};

const strip = () => screen.getByRole('navigation', { name: 'Editor views' });

describe('the editor header', () => {
  afterEach(() => vi.restoreAllMocks());

  it('needs no views menu when every view fits', () => {
    render(<Header activeTab="scene" onTabChange={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'All views' })).toBeNull();
    expect(screen.getByRole('button', { name: /Scene/ }).getAttribute('aria-current')).toBe('page');
  });

  it('offers every view from a menu when some are out of sight, marking the open one', () => {
    narrowWindow(200);
    const onTabChange = vi.fn();
    render(<Header activeTab="scene" onTabChange={onTabChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'All views' }));
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(10);
    expect(screen.getByRole('menuitem', { name: /Scene/ }).textContent).toContain('Open now');
    fireEvent.click(screen.getByRole('menuitem', { name: /Characters/ }));
    expect(onTabChange).toHaveBeenCalledWith('character');
  });

  it('keeps the open view in sight and marks the side with views hidden', () => {
    narrowWindow(200);
    const { container, rerender } = render(<Header activeTab="character" onTabChange={() => undefined} />);
    // Characters is the tenth tab: the strip scrolls until its right edge is in sight.
    expect(strip().scrollLeft).toBe(TAB_WIDTH * 10 - 200);
    fireEvent.scroll(strip());
    expect(container.querySelector('.bg-gradient-to-r')).not.toBeNull();
    expect(container.querySelector('.bg-gradient-to-l')).toBeNull();

    rerender(<Header activeTab="scene" onTabChange={() => undefined} />);
    expect(strip().scrollLeft).toBe(0);
    fireEvent.scroll(strip());
    expect(container.querySelector('.bg-gradient-to-r')).toBeNull();
    expect(container.querySelector('.bg-gradient-to-l')).not.toBeNull();
  });
});
