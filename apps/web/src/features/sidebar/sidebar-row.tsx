import { type CSSProperties, type ReactNode } from 'react';
import { MenuItem, MoreButton } from '../../shared/menu/menu.js';
import { t } from '../../shared/i18n/i18n.js';
import {
  actionIcon,
  scopeIcons,
  scopeKey,
  type Action,
  type Scope,
} from './model.js';

import { useSidebar } from './hooks/use-sidebar.js';

/** One sidebar row: icon, name, count, "..." menu; drags and takes drops. */
export const SidebarRow = ({
  target,
  name,
  options = {},
}: {
  target: Scope;
  name: string;
  options?: {
    actions?: Action[];
    prefix?: ReactNode;
    depth?: number;
    /** Runs instead of showing the row's view (a section opens or closes). */
    pick?: () => void;
  };
}) => {
  const {
    menu,
    setMenu,
    editor,
    drag,
    setDrag,
    drop,
    setDrop,
    idPrefix,
    pending,
    dropAction,
    dropEdge,
    scope,
    select,
    activeCount,
  } = useSidebar();
  const { actions, prefix, depth = 0, pick } = options;
  const key = scopeKey(target);
  const selected = scopeKey(scope) === key;
  const canDrag =
    !pending && !editor && 'id' in target && target.kind !== 'tag';
  const expanded = menu === key;
  const actionId = `${idPrefix}-${key}-actions`;
  const Icon = scopeIcons[target.kind];
  return (
    <div
      className={`sidebar-row sidebar-row-${target.kind}${selected ? ' sidebar-row-active' : ''}`}
      data-depth={depth}
      style={depth ? ({ '--depth': depth } as CSSProperties) : undefined}
      data-drop={drop?.key === key ? drop.edge : undefined}
      onContextMenu={
        actions && !pending && !editor
          ? (event) => {
              event.preventDefault();
              setMenu(key);
            }
          : undefined
      }
      draggable={canDrag}
      onDragStart={
        canDrag && 'id' in target
          ? (event) => {
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('application/x-notex-sidebar', key);
              setMenu(undefined);
              setDrag(target);
            }
          : undefined
      }
      onDragEnd={() => {
        setDrag(undefined);
        setDrop(undefined);
      }}
      onDragOver={(event) => {
        if (!drag) return;
        const edge = dropEdge(event, target);
        if (!dropAction(target, edge)) {
          if (drop) setDrop(undefined);
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (drop?.key !== key || drop.edge !== edge) setDrop({ key, edge });
      }}
      onDragLeave={(event) => {
        if (
          drop?.key === key &&
          !(
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
        )
          setDrop(undefined);
      }}
      onDrop={(event) => {
        const action = dropAction(target, dropEdge(event, target));
        if (!action) return;
        event.preventDefault();
        setDrop(undefined);
        setDrag(undefined);
        action();
      }}
    >
      {prefix}
      <button
        type="button"
        className="sidebar-row-label"
        aria-current={selected ? 'page' : undefined}
        onClick={() => {
          setMenu(undefined);
          if (pick) pick();
          else select(target);
        }}
      >
        {Icon && <Icon aria-hidden="true" />}
        <span>{name}</span>
        {selected && activeCount !== undefined && (
          <span className="sidebar-count" aria-hidden="true">
            {activeCount}
          </span>
        )}
      </button>
      {actions && (
        <MoreButton
          className="sidebar-row-actions"
          aria-label={t('Actions for {name}', { name })}
          aria-expanded={expanded}
          aria-controls={expanded ? actionId : undefined}
          disabled={pending || !!editor}
          onClick={() => setMenu(expanded ? undefined : key)}
        />
      )}
      {actions && expanded && (
        <div
          className="sidebar-menu"
          id={actionId}
          role="group"
          aria-label={t('Actions for {name}', { name })}
        >
          {actions.map(({ label, run, disabled }) => {
            const ActionIcon = actionIcon(label);
            return (
              <MenuItem
                key={label}
                onClick={run}
                disabled={disabled || pending}
                icon={ActionIcon && <ActionIcon aria-hidden="true" />}
              >
                {label}
              </MenuItem>
            );
          })}
        </div>
      )}
    </div>
  );
};
