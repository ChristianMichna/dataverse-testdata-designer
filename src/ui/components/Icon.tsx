const PATHS = {
    table: "M3 4h14v12H3zM3 8h14M8 8v8",
    activity: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM10 6v4l3 2",
    custom: "M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM13.5 11v5M11 13.5h5",
    search: "M8.5 3a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13 13l4 4",
    play: "M6 4l10 6-10 6z",
    plus: "M10 4v12M4 10h12",
    chevron: "M7 4l6 6-6 6",
    settings: "M3 6h14M3 10h14M3 14h14M7 4v4M13 8v4M9 12v4",
    close: "M5 5l10 10M15 5L5 15",
    panelLeft: "M3 4h14v12H3zM8 4v12",
    panelRight: "M3 4h14v12H3zM12 4v12",
    panelBottom: "M3 4h14v12H3zM3 12h14",
    fit: "M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4",
    tidy: "M3 8h4v4H3zM13 4h4v4h-4zM13 12h4v4h-4zM7 10h3M10 6v8M10 6h3M10 14h3",
    undo: "M7 4L3 8l4 4M3 8h9a5 5 0 0 1 0 10H8",
    redo: "M13 4l4 4-4 4M17 8H8a5 5 0 0 0 0 10h4",
    check: "M4 10.5l4 4 8-9",
    alert: "M10 3l8 14H2zM10 8v4M10 14v1",
    cards: "M3 7h9v9H3zM7 7V4h9v9h-4",
    link: "M8.5 11.5l3-3M7.5 9.5L6 11a2.6 2.6 0 0 0 3.7 3.7l1.3-1.3M12.5 10.5L14 9a2.6 2.6 0 0 0-3.7-3.7L9 6.6",
    records: "M4 5h12M4 10h12M4 15h12",
    save: "M4 3h10l3 3v11H4zM7 3v4h6V3M7 17v-5h6v5",
    file: "M5 3h7l4 4v10H5zM12 3v4h4",
    more: "M4 10a.9.9 0 1 0 1.8 0 .9.9 0 1 0-1.8 0zM9.1 10a.9.9 0 1 0 1.8 0 .9.9 0 1 0-1.8 0zM14.2 10a.9.9 0 1 0 1.8 0 .9.9 0 1 0-1.8 0z",
    info: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM10 9v5M10 6.5v.5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
    return (
        <svg
            aria-hidden="true"
            width={size}
            height={size}
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <path d={PATHS[name]} />
        </svg>
    );
}
