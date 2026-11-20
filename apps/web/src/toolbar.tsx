import { useId, useRef, type ReactNode } from 'react';

export function ToolbarPopover({
  label,
  icon,
  closeOnAction,
  children,
}: {
  label: string;
  icon: ReactNode;
  closeOnAction?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        type="button"
        className="toolbar-icon"
        aria-label={label}
        title={label}
        popoverTarget={id}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          const { left, bottom } = event.currentTarget.getBoundingClientRect();
          panel.current?.style.setProperty('--popover-left', `${left}px`);
          panel.current?.style.setProperty('--popover-top', `${bottom}px`);
        }}
      >
        {icon}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className="toolbar-popover"
        role="group"
        aria-label={label}
        onClickCapture={
          closeOnAction
            ? (event) => {
                if (
                  event.target instanceof Element &&
                  event.target.closest('button')
                )
                  event.currentTarget.hidePopover();
              }
            : undefined
        }
      >
        {children}
      </div>
    </>
  );
}
