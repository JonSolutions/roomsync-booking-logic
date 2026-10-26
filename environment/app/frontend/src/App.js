import React, { useCallback, useEffect, useState } from 'react';
import * as api from './api';
import './App.css';

function RoomCard({ room, bookForm, onFormChange, onDeleteRoom, onBook, onCancel, onRenameRoom, onMergeRoom, allRooms }) {
  const [renameValue, setRenameValue] = useState(room.name);
  const [mergeTarget, setMergeTarget] = useState('');

  async function handleBookSubmit(e) {
    e.preventDefault();
    await onBook(room.id);
  }

  async function handleRenameSubmit(e) {
    e.preventDefault();
    await onRenameRoom(room.id, renameValue);
  }

  async function handleMergeSubmit(e) {
    e.preventDefault();
    if (!mergeTarget) return;
    await onMergeRoom(room.id, Number(mergeTarget));
    setMergeTarget('');
  }

  const mergeCandidates = allRooms.filter((r) => r.id !== room.id);

  return (
    <div className="room-card" data-testid={`room-${room.id}`}>
      <div className="room-header">
        <h2 style={{ margin: 0 }} data-testid={`room-name-${room.id}`}>
          {room.name}
        </h2>
        <button className="btn-small btn-danger" onClick={() => onDeleteRoom(room.id)} data-testid={`del-room-${room.id}`}>
          Delete Room
        </button>
      </div>

      <form onSubmit={handleRenameSubmit} style={{ marginBottom: '15px' }}>
        <input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          style={{ width: '200px' }}
          data-testid={`rename-input-${room.id}`}
        />
        <button type="submit" className="btn-small" data-testid={`rename-btn-${room.id}`}>
          Rename
        </button>
      </form>

      {mergeCandidates.length > 0 && (
        <form onSubmit={handleMergeSubmit} style={{ marginBottom: '15px', minWidth: 0 }}>
          <select
            value={mergeTarget}
            onChange={(e) => setMergeTarget(e.target.value)}
            style={{ maxWidth: '220px' }}
            data-testid={`merge-select-${room.id}`}
          >
            <option value="">Merge into...</option>
            {mergeCandidates.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name.length > 30 ? `${r.name.slice(0, 30)}…` : r.name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-small" data-testid={`merge-btn-${room.id}`}>
            Merge
          </button>
        </form>
      )}

      <div style={{ fontSize: '15px', color: '#4b5563', marginBottom: '20px' }}>
        <span data-testid={`occupants-${room.id}`} style={{ marginRight: '25px', fontWeight: '600' }}>
          Occupancy: {room.currentOccupants} / {room.maxOccupants}
        </span>
        <span data-testid={`revenue-${room.id}`}>Est. Revenue: ${room.expectedRevenue.toFixed(2)}</span>
      </div>

      <form
        onSubmit={handleBookSubmit}
        style={{ background: '#f3f4f6', padding: '15px', borderRadius: '6px', marginBottom: '20px' }}
      >
        <input
          value={bookForm.guestName || ''}
          onChange={(e) => onFormChange(room.id, 'guestName', e.target.value)}
          placeholder="Guest Name"
          required
          style={{ width: '200px' }}
        />
        <input
          value={bookForm.guests || ''}
          onChange={(e) => onFormChange(room.id, 'guests', e.target.value)}
          type="number"
          placeholder="Guests"
          required
          style={{ width: '90px' }}
        />
        <input
          value={bookForm.nights || ''}
          onChange={(e) => onFormChange(room.id, 'nights', e.target.value)}
          type="number"
          placeholder="Nights"
          required
          style={{ width: '90px' }}
        />
        <button type="submit" data-testid={`book-btn-${room.id}`}>
          Book Room
        </button>
      </form>

      <div>
        <h4 style={{ margin: '0 0 10px 0' }}>Active Reservations:</h4>
        {room.reservations.length === 0 && (
          <p style={{ color: '#9ca3af', fontSize: '13px', margin: 0 }}>No active bookings.</p>
        )}
        {room.reservations.map((res) => (
          <div key={res.id} className="res-row" data-testid={`res-${res.id}`}>
            <div>
              <strong>{res.guestName}</strong>
              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '4px' }}>
                {res.guests} Guests | {res.nights} Nights
              </div>
            </div>
            <button
              className="btn-small btn-warning"
              onClick={() => onCancel(room.id, res.id)}
              data-testid={`cancel-${res.id}`}
            >
              Cancel
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const [rooms, setRooms] = useState([]);
  const [archivedRooms, setArchivedRooms] = useState([]);
  const [form, setForm] = useState({ name: '', maxOccupants: '', pricePerNight: '' });
  const [bookForms, setBookForms] = useState({});
  const [error, setError] = useState('');

  const fetchRooms = useCallback(async () => {
    setRooms(await api.getRooms());
    setArchivedRooms(await api.getArchivedRooms());
  }, []);

  useEffect(() => {
    fetchRooms().catch((e) => setError(e.message));
  }, [fetchRooms]);

  async function handleCreateRoom(e) {
    e.preventDefault();
    setError('');
    try {
      await api.createRoom(form.name, form.maxOccupants, form.pricePerNight);
      setForm({ name: '', maxOccupants: '', pricePerNight: '' });
      await fetchRooms();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteRoom(id) {
    setError('');
    try {
      await api.deleteRoom(id);
      await fetchRooms();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRestoreRoom(id) {
    setError('');
    try {
      await api.restoreRoom(id);
      await fetchRooms();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRenameRoom(id, name) {
    setError('');
    try {
      await api.renameRoom(id, name);
      await fetchRooms();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleMergeRoom(sourceId, targetId) {
    setError('');
    try {
      await api.mergeRoom(sourceId, targetId);
      await fetchRooms();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleBook(roomId) {
    setError('');
    try {
      const form = bookForms[roomId] || {};
      await api.bookRoom(roomId, form.guestName, form.nights, form.guests);
      setBookForms((prev) => ({ ...prev, [roomId]: { guestName: '', nights: '', guests: '' } }));
      await fetchRooms();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCancel(roomId, resId) {
    setError('');
    try {
      await api.cancelReservation(roomId, resId);
    } catch (err) {
      setError(err.message);
    }
  }

  function updateForm(id, field, value) {
    setBookForms((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [field]: value } }));
  }

  return (
    <div>
      <div className="top-nav">
        <h2 style={{ margin: 0 }}>RoomSync Dashboard</h2>
      </div>

      <div className="main-content">
        {error && (
          <div className="banner banner--error" data-testid="error-banner">
            {error}
          </div>
        )}

        <div className="room-card" style={{ background: '#f8fafc' }}>
          <form onSubmit={handleCreateRoom} style={{ display: 'flex', alignItems: 'center' }}>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Room Name (e.g. Dorm A)"
              required
              style={{ width: '200px' }}
            />
            <input
              value={form.maxOccupants}
              onChange={(e) => setForm({ ...form, maxOccupants: e.target.value })}
              type="number"
              placeholder="Max Occupants"
              required
              style={{ width: '130px' }}
            />
            <input
              value={form.pricePerNight}
              onChange={(e) => setForm({ ...form, pricePerNight: e.target.value })}
              type="number"
              step="0.01"
              placeholder="Price/Night"
              required
              style={{ width: '110px' }}
            />
            <button type="submit" data-testid="create-room-btn">
              Add Room
            </button>
          </form>
        </div>

        {rooms.map((room) => (
          <RoomCard
            key={room.id}
            room={room}
            allRooms={rooms}
            bookForm={bookForms[room.id] || {}}
            onFormChange={updateForm}
            onDeleteRoom={handleDeleteRoom}
            onRenameRoom={handleRenameRoom}
            onMergeRoom={handleMergeRoom}
            onBook={handleBook}
            onCancel={handleCancel}
          />
        ))}

        {archivedRooms.length > 0 && (
          <div className="room-card" style={{ background: '#f8fafc' }} data-testid="archived-panel">
            <h4 style={{ margin: '0 0 10px 0' }}>Archived Rooms:</h4>
            {archivedRooms.map((room) => (
              <div key={room.id} className="res-row" data-testid={`archived-room-${room.id}`}>
                <span>{room.name}</span>
                <button
                  className="btn-small"
                  onClick={() => handleRestoreRoom(room.id)}
                  data-testid={`restore-btn-${room.id}`}
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
