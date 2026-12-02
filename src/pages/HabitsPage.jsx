import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useViewedUser } from '../contexts/ViewedUserContext';
import {
  subscribeHabits,
  subscribeEntriesForUserInRange,
  createHabit,
  updateHabit,
  updateHabitsOrder,
  archiveHabit,
  setEntry,
  deleteEntry,
  syncRewardPayoutsForEntry,
} from '../firebase/firestore';
import { lastNDays } from '../utils/dates';
import { markPrimaryDataReady } from '../utils/deferredStart';
import HabitGrid from '../components/habits/HabitGrid';
import HabitForm from '../components/habits/HabitForm';
import Modal from '../components/common/Modal';
import Spinner from '../components/common/Spinner';

const WINDOW_SIZE = 10;

function habitOrderKey(habit) {
  if (habit.order != null) return habit.order;
  return habit.createdAt?.toMillis ? habit.createdAt.toMillis() : 0;
}

export default function HabitsPage() {
  const { user, isAdmin } = useAuth();
  const { viewedUid, isViewingSelf, users } = useViewedUser();
  const [habits, setHabits] = useState(null);
  const [entries, setEntries] = useState(null);
  // Taps show instantly: the new value lives here until Firestore confirms
  // (or rolls back on failure), keyed `${habitId}_${date}`.
  const [pending, setPending] = useState(() => new Map());
  const writeSeq = useRef(0);
  const [showForm, setShowForm] = useState(false);
  const [editingHabit, setEditingHabit] = useState(null);

  // Most recent day first (leftmost) - on a narrow phone screen the columns
  // that scroll off to the right are the ones you'd otherwise never see.
  const dateKeys = useMemo(() => [...lastNDays(WINDOW_SIZE)].reverse(), []);
  const rangeStart = dateKeys[dateKeys.length - 1];
  const rangeEnd = dateKeys[0];

  useEffect(() => {
    if (!viewedUid) return undefined;
    setHabits(null);
    const unsub = subscribeHabits(viewedUid, setHabits);
    return unsub;
  }, [viewedUid]);

  useEffect(() => {
    if (!viewedUid) return undefined;
    return subscribeEntriesForUserInRange(viewedUid, rangeStart, rangeEnd, setEntries);
  }, [viewedUid, rangeStart, rangeEnd]);

  // Grid is usable - now let the heavier background listeners start.
  useEffect(() => {
    if (habits !== null && entries !== null) markPrimaryDataReady();
  }, [habits, entries]);

  const sortedHabits = useMemo(() => {
    if (!habits) return habits;
    return [...habits].sort((a, b) => habitOrderKey(a) - habitOrderKey(b));
  }, [habits]);

  const entriesByHabit = useMemo(() => {
    const map = new Map();
    const byHabit = (habitId) => {
      if (!map.has(habitId)) map.set(habitId, new Map());
      return map.get(habitId);
    };
    for (const e of entries || []) byHabit(e.habit_id).set(e.date, e);
    for (const { habitId, date, value } of pending.values()) {
      if (value === null) byHabit(habitId).delete(date);
      else byHabit(habitId).set(date, { habit_id: habitId, date, value });
    }
    return map;
  }, [entries, pending]);

  function handleCellChange(habit, dateKey, value) {
    const key = `${habit.id}_${dateKey}`;
    const seq = ++writeSeq.current;
    setPending((prev) => new Map(prev).set(key, { habitId: habit.id, date: dateKey, value, seq }));
    const clear = () =>
      setPending((prev) => {
        // A newer tap on the same cell owns the override now.
        if (prev.get(key)?.seq !== seq) return prev;
        const next = new Map(prev);
        next.delete(key);
        return next;
      });

    const write = value === null ? deleteEntry(habit.id, viewedUid, dateKey) : setEntry(habit.id, viewedUid, dateKey, value);
    write
      .then(() => syncRewardPayoutsForEntry(viewedUid, habit, dateKey, value))
      .catch((err) => console.error('Failed to save entry', err))
      .finally(clear);
  }

  async function handleSaveHabit(data) {
    if (editingHabit) {
      await updateHabit(editingHabit.id, data);
    } else {
      const maxOrder = sortedHabits?.length ? Math.max(...sortedHabits.map(habitOrderKey)) : -1;
      await createHabit({ ...data, order: maxOrder + 1 });
    }
    setShowForm(false);
    setEditingHabit(null);
  }

  async function handleArchive(habit) {
    await archiveHabit(habit.id);
    setShowForm(false);
    setEditingHabit(null);
  }

  async function handleReorder(orderedHabitIds) {
    await updateHabitsOrder(orderedHabitIds);
  }

  // Everyone manages their own habits (create/edit/archive/reorder); admin
  // can additionally manage anyone's - matches the Firestore rules below.
  const canManageHabits = isAdmin || isViewingSelf;

  return (
    <div>
      <div className="page-header">
        <h1>Habits</h1>
        {canManageHabits && (
          <button
            className="btn"
            onClick={() => {
              setEditingHabit(null);
              setShowForm(true);
            }}
          >
            + Add
          </button>
        )}
      </div>

      {sortedHabits === null ? (
        <Spinner />
      ) : sortedHabits.length === 0 ? (
        <div className="empty-state">No habits yet. {canManageHabits && 'Tap "+ Add" to create your first one.'}</div>
      ) : (
        <HabitGrid
          habits={sortedHabits}
          entriesByHabit={entriesByHabit}
          dateKeys={dateKeys}
          editable={isViewingSelf}
          canManageHabits={canManageHabits}
          onCellChange={handleCellChange}
          onEditHabit={(habit) => {
            setEditingHabit(habit);
            setShowForm(true);
          }}
          onReorder={handleReorder}
        />
      )}

      {isAdmin && sortedHabits && sortedHabits.length > 0 && !isViewingSelf && (
        <p style={{ color: 'var(--text-faint)', fontSize: '0.8rem', marginTop: 12 }}>
          Viewing {users.find((u) => u.id === viewedUid)?.name}'s habits - you can add, edit, or reorder them from
          here, but daily check-offs are hers to log.
        </p>
      )}

      {showForm && (
        <Modal
          title={editingHabit ? 'Edit habit' : 'New habit'}
          onClose={() => {
            setShowForm(false);
            setEditingHabit(null);
          }}
        >
          <HabitForm
            habit={editingHabit}
            users={users}
            currentUid={user.uid}
            isAdmin={isAdmin}
            onSave={handleSaveHabit}
            onCancel={() => {
              setShowForm(false);
              setEditingHabit(null);
            }}
            onDelete={handleArchive}
          />
        </Modal>
      )}
    </div>
  );
}
