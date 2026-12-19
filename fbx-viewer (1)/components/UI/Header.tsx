
import React, { useLayoutEffect, useRef, useState } from 'react';
import { BlueprintIcon, BrushIcon, GamepadIcon, GearIcon, GraphIcon, GridIcon, HistoryIcon, LanguagesIcon, LayoutIcon, MaterialIcon, PersonIcon, RetextureIcon, SaveIcon, SlidersIcon, TilesIcon, TreesIcon } from './Icons';
import { useScene } from '../../context/SceneContext';
import type { ProjectTemplate } from '../../types';
import { NewProjectMenu } from './NewProjectMenu';
import { MenuButton, type MenuButtonItem } from './MenuButton';
import { IconButton } from './kit';
import { SettingsModal } from '../Settings/SettingsModal';
import { GameSettingsPanel } from '../Settings/GameSettingsPanel';
import { LocalizationPanel } from '../Settings/LocalizationPanel';

type EditorTab = 'scene' | 'graph' | 'blueprint' | 'sandbox' | 'hud' | 'retexture' | 'paint' | 'materials' | 'environment' | 'character';

interface HeaderProps {
  activeTab?: EditorTab;
  onTabChange?: (tab: EditorTab) => void;
}

const TABS: readonly { id: EditorTab; label: string; icon: React.ReactNode }[] = [
  { id: 'scene', label: 'Scene', icon: <GridIcon size={13} /> },
  { id: 'environment', label: 'Environment', icon: <TreesIcon size={13} /> },
  { id: 'graph', label: 'Graph', icon: <GraphIcon size={13} /> },
  { id: 'blueprint', label: 'Blueprints', icon: <BlueprintIcon size={13} /> },
  { id: 'sandbox', label: 'Sandbox', icon: <GamepadIcon size={13} /> },
  { id: 'hud', label: 'HUD/UI', icon: <LayoutIcon size={13} /> },
  { id: 'retexture', label: 'Retexture', icon: <RetextureIcon size={13} /> },
  { id: 'paint', label: 'Paint', icon: <BrushIcon size={13} /> },
  { id: 'materials', label: 'Materials', icon: <MaterialIcon size={13} /> },
  { id: 'character', label: 'Characters', icon: <PersonIcon size={13} /> },
];

/** How tightly the tabs sit: roomy where there is room, closer together where not, and only icons (the open tab keeps its name) where even that does not fit. */
type TabDensity = 'roomy' | 'compact' | 'icons';
const TAB_PADDING: Record<TabDensity, string> = { roomy: 'px-2.5', compact: 'px-1.5', icons: 'px-2' };

export const Header: React.FC<HeaderProps> = ({ activeTab, onTabChange }) => {
  const { saveProject, saveProjectAs, exportProject, buildGame, importProject, importLegacyProject, migrateLegacyBrowserProject, loadProject, openRecentProject, recoverProject, createNewProject, closeProject, isLoading, projectStatus } = useScene();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [gameSettingsOpen, setGameSettingsOpen] = useState(false);
  const [localizationOpen, setLocalizationOpen] = useState(false);

  // The tabs sit as roomy as the header allows, measured against unseen copies of the named tabs.
  const tabStrip = useRef<HTMLElement>(null);
  const roomyRuler = useRef<HTMLDivElement>(null);
  const compactRuler = useRef<HTMLDivElement>(null);
  const [density, setDensity] = useState<TabDensity>('roomy');
  // Where even icons do not fit, the strip scrolls: a fade marks each side with views out of sight,
  // and the views menu beside it lists them all, so no view is ever only reachable by scrolling.
  const [hidden, setHidden] = useState({ before: false, after: false });
  useLayoutEffect(() => {
    const strip = tabStrip.current;
    const roomy = roomyRuler.current;
    const compact = compactRuler.current;
    if (!strip || !roomy || !compact) return undefined;
    const measure = () => {
      const before = strip.scrollLeft > 1;
      const after = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
      setHidden((last) => (last.before === before && last.after === after ? last : { before, after }));
    };
    const fit = () => {
      const room = strip.clientWidth;
      setDensity(roomy.scrollWidth <= room ? 'roomy' : compact.scrollWidth <= room ? 'compact' : 'icons');
      measure();
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    for (const element of [strip, roomy, compact]) observer?.observe(element);
    strip.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer?.disconnect();
      strip.removeEventListener('scroll', measure);
    };
  }, []);
  // The open view's tab is always in sight, whichever way it was opened.
  useLayoutEffect(() => {
    const strip = tabStrip.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !tab) return;
    if (tab.offsetLeft < strip.scrollLeft) strip.scrollLeft = tab.offsetLeft;
    else if (tab.offsetLeft + tab.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = tab.offsetLeft + tab.offsetWidth - strip.clientWidth;
  }, [activeTab, density]);
  const overflowing = hidden.before || hidden.after;
  const viewItems: MenuButtonItem[] = TABS.map((tab) => ({
    label: tab.label,
    description: activeTab === tab.id ? 'Open now' : undefined,
    onSelect: () => onTabChange?.(tab.id),
  }));

  const tabLook = (tab: (typeof TABS)[number], look: TabDensity): { named: boolean; className: string } => {
    const active = activeTab === tab.id;
    return {
      named: active || look !== 'icons',
      className: `relative flex shrink-0 items-center gap-1.5 ${TAB_PADDING[look]} text-xs outline-none transition-colors duration-75 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent ${active ? 'font-medium text-ink' : 'text-ink-2 hover:text-ink'}`,
    };
  };
  const ruler = (look: TabDensity, ref: React.RefObject<HTMLDivElement | null>) => (
    <div ref={ref} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 flex h-0 w-max overflow-hidden">
      {TABS.map((tab) => (
        <span key={tab.id} className={tabLook(tab, look).className}>{tab.icon}{tab.label}</span>
      ))}
    </div>
  );

  // Project actions notify through useProjectManager and retain their rejected
  // promise for programmatic callers.  Header events are fire-and-forget UI
  // boundaries, so consume that rejection here to avoid duplicate global
  // unhandled-rejection diagnostics after a cancelled/failed dialog.
  const runProjectAction = (action: () => Promise<unknown>) => {
      void action().catch(() => undefined);
  };

  // Opening the menu and choosing a template are two deliberate steps, which
  // replaces the old click-twice confirmation for a new project.
  const handleNewProject = (template: ProjectTemplate) => {
      runProjectAction(() => createNewProject(template));
  };

  const noProject = !projectStatus.projectId;
  const cannotWrite = noProject || projectStatus.readOnly;
  const fileItems: MenuButtonItem[] = [
    { label: 'Open project', onSelect: () => runProjectAction(loadProject) },
    { label: 'Save', disabled: cannotWrite, onSelect: () => runProjectAction(saveProject) },
    { label: 'Save as', disabled: cannotWrite, onSelect: () => runProjectAction(saveProjectAs) },
    { label: 'Close project', disabled: noProject, onSelect: () => runProjectAction(closeProject) },
    ...projectStatus.recentProjects.map((recent): MenuButtonItem => ({ group: 'Recent', label: recent.name, onSelect: () => runProjectAction(() => openRecentProject(recent.projectId)) })),
    { group: 'Import and export', label: 'Import project', description: 'Open an .auvrapack project file', onSelect: () => runProjectAction(importProject) },
    { group: 'Import and export', label: 'Export project', description: 'Save this project as an .auvrapack file', disabled: noProject, onSelect: () => runProjectAction(exportProject) },
    { group: 'Import and export', label: 'Import legacy file', description: 'Import a legacy .forge project', onSelect: () => runProjectAction(importLegacyProject) },
    { group: 'Import and export', label: 'Browser data', description: 'Copy read-only OmniRenderDB data into this empty native project', disabled: cannotWrite, onSelect: () => runProjectAction(migrateLegacyBrowserProject) },
  ];
  const buildItems: MenuButtonItem[] = [
    { label: 'Web', description: 'A static folder to host over http or https', disabled: noProject, onSelect: () => runProjectAction(() => buildGame('web')) },
    { label: 'Windows', description: 'A folder with a .exe', disabled: noProject, onSelect: () => runProjectAction(() => buildGame('windows')) },
  ];
  const recoveryItems: MenuButtonItem[] = projectStatus.recoveryPoints.map((point) => ({
    label: point.kind,
    description: point.size ? `${Math.round(point.size / 1024)} KiB` : undefined,
    onSelect: () => runProjectAction(() => recoverProject(point.recoveryId)),
  }));

  return (
    <div className="relative z-50 flex h-9 min-w-0 shrink-0 items-stretch gap-3 border-b border-ground bg-panel pl-1.5 pr-2">
       {ruler('roomy', roomyRuler)}
       {ruler('compact', compactRuler)}
       <div className="flex shrink-0 items-center gap-0.5">
         <NewProjectMenu onCreate={handleNewProject} disabled={isLoading} unsavedChanges={Boolean(projectStatus.projectId && projectStatus.dirty)} />
         <MenuButton label="File" title="Open, save, import and export projects" disabled={isLoading} items={fileItems} />
         <MenuButton label="Build" title="Build the game to run outside the editor" disabled={isLoading} items={buildItems} />
       </div>

       <div className="relative flex min-w-0 flex-1 items-stretch">
       <nav ref={tabStrip} aria-label="Editor views" className="scrollbar-none flex min-w-0 flex-1 items-stretch overflow-x-auto">
         {TABS.map((tab) => {
           const active = activeTab === tab.id;
           const { named, className } = tabLook(tab, density);
           return (
             <button
               key={tab.id}
               type="button"
               aria-current={active ? 'page' : undefined}
               aria-label={named ? undefined : tab.label}
               title={named ? undefined : tab.label}
               onClick={() => onTabChange?.(tab.id)}
               className={className}
             >
               <span className={active ? 'text-accent' : 'text-ink-3'}>{tab.icon}</span>
               {named && tab.label}
               {active && <span className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-t-sm bg-accent" />}
             </button>
           );
         })}
       </nav>
       {hidden.before && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-panel to-transparent" />}
       {hidden.after && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-panel to-transparent" />}
       </div>
       {overflowing && (
         <div className="flex shrink-0 items-center">
           <MenuButton label="All views" hideLabel icon={<TilesIcon size={13} />} title="Some views are out of sight: open any view from this list" items={viewItems} />
         </div>
       )}

       <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1">
         {typeof projectStatus.progress === 'number' && <div className="text-2xs tabular-nums text-accent">{Math.round(projectStatus.progress * 100)}%</div>}
         {projectStatus.recoveryAvailable && (recoveryItems.length > 0
           ? <MenuButton label="Recovery" hideLabel icon={<HistoryIcon size={13} className="text-warn" />} title="This project can be put back to an earlier state" disabled={isLoading} items={recoveryItems} />
           : <div className="flex h-6 items-center px-1 text-warn" title="Project recovery is available"><HistoryIcon size={13} /></div>)}
         <div className="flex max-w-36 items-center gap-1.5 px-1 text-2xs text-ink-2" title={projectStatus.name || 'No project open'}>
           <span className="truncate">{projectStatus.name || 'No project'}{projectStatus.readOnly ? ' (read-only)' : ''}</span>
           {projectStatus.dirty && <span aria-label="Unsaved changes" title="Unsaved changes" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
         </div>
         <IconButton label={projectStatus.readOnly ? 'Project is read-only' : 'Save project'} disabled={isLoading || cannotWrite} onClick={() => runProjectAction(saveProject)}>
           <SaveIcon size={14} />
         </IconButton>
         <span className="mx-0.5 h-4 w-px bg-line" />
         <IconButton label="Game settings" onClick={() => setGameSettingsOpen(true)}><SlidersIcon size={14} /></IconButton>
         <IconButton label="Localization: text translations for the game" onClick={() => setLocalizationOpen(true)}><LanguagesIcon size={14} /></IconButton>
         <IconButton label="Settings: AI providers" onClick={() => setSettingsOpen(true)}><GearIcon size={14} /></IconButton>
       </div>
       {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
       {gameSettingsOpen && <GameSettingsPanel onClose={() => setGameSettingsOpen(false)} />}
       {localizationOpen && <LocalizationPanel onClose={() => setLocalizationOpen(false)} />}
    </div>
  );
};
