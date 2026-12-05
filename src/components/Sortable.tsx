// Drag-and-drop ordering with @dnd-kit. Items move with the mouse, a finger or the keyboard: focus the handle, press
// Space, move with the arrow keys and press Space again. Screen readers hear what happens.

import { createContext, useContext, useMemo, type CSSProperties, type ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { useI18n } from '../i18n';

interface SortableListProps<T extends { id: string }> {
  items: T[];
  onReorder: (items: T[]) => void;
  /** How an item is named in screen reader announcements. */
  describe: (item: T) => string;
  children: (item: T, index: number) => ReactNode;
}

export function SortableList<T extends { id: string }>({ items, onReorder, describe, children }: SortableListProps<T>) {
  const { t } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = useMemo(() => items.map((i) => i.id), [items]);
  const name = (id: string | number) => {
    const item = items.find((i) => i.id === id);
    return item ? describe(item) || t('sort.unnamed') : '';
  };
  const position = (id: string | number | undefined) => ids.indexOf(String(id)) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('sort.picked', { name: name(active.id), position: position(active.id), count: ids.length }),
    onDragOver: ({ active, over }) => (over ? t('sort.moved', { name: name(active.id), position: position(over.id), count: ids.length }) : undefined),
    onDragEnd: ({ active, over }) => (over ? t('sort.dropped', { name: name(active.id), position: position(over.id), count: ids.length }) : undefined),
    onDragCancel: ({ active }) => t('sort.cancelled', { name: name(active.id) }),
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from >= 0 && to >= 0) onReorder(arrayMove(items, from, to));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{ announcements, screenReaderInstructions: { draggable: t('sort.instructions') } }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {items.map((item, index) => (
          <SortableItem key={item.id} id={item.id}>
            {children(item, index)}
          </SortableItem>
        ))}
      </SortableContext>
    </DndContext>
  );
}

interface Handle {
  ref: (element: HTMLElement | null) => void;
  props: Record<string, unknown>;
}

const HandleContext = createContext<Handle | null>(null);

function SortableItem({ id, children }: { id: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
  const handle = useMemo(() => ({ ref: setActivatorNodeRef, props: { ...attributes, ...listeners } }), [attributes, listeners, setActivatorNodeRef]);
  return (
    <div ref={setNodeRef} style={style} className={`sortable-item${isDragging ? ' dragging' : ''}`}>
      <HandleContext.Provider value={handle}>{children}</HandleContext.Provider>
    </div>
  );
}

/** The grip that starts dragging. Only the handle drags, so text fields in the item keep working normally. */
export function DragHandle({ label }: { label: string }) {
  const handle = useContext(HandleContext);
  return (
    <button type="button" className="drag-handle" ref={handle?.ref} {...handle?.props} aria-label={label} title={label}>
      <GripVertical size={18} aria-hidden />
    </button>
  );
}
