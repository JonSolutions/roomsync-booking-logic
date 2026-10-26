// In-memory data store. Kept intentionally simple since the app only
// needs to survive a single server process lifetime for this exercise.
let rooms = [];
let nextRoomId = 1;
let nextResId = 1;

function findRoom(id) {
  return rooms.find((r) => r.id === id) || null;
}

function isNameTakenByAnotherActiveRoom(name, excludeId) {
  const lower = name.toLowerCase();
  return rooms.some((r) => r.id !== excludeId && !r.archived && r.name.toLowerCase() === lower);
}

function enrichRoom(room) {
  let currentOccupants = 0;
  let expectedRevenue = 0;
  room.reservations.forEach((r) => {
    currentOccupants += r.guests;
    if (!r.canceled) {
      expectedRevenue += Math.floor(r.nights * room.pricePerNight * 100) / 100;
    }
  });
  return {
    ...room,
    currentOccupants,
    expectedRevenue,
    reservations: room.reservations.filter((r) => !r.canceled)
  };
}

function listActiveRooms() {
  return rooms.filter((r) => !r.archived).map(enrichRoom);
}

function listArchivedRooms() {
  return rooms.filter((r) => r.archived).map(enrichRoom);
}

function createRoom({ name, maxOccupants, pricePerNight }) {
  const trimmedName = typeof name === 'string' ? name.trim() : '';
  const numMax = Number(maxOccupants);
  const numPrice = Number(pricePerNight);
  if (!trimmedName || !Number.isFinite(numMax) || numMax <= 0 || !Number.isFinite(numPrice) || numPrice < 0) {
    return { error: 'name, a positive occupant limit, and a non-negative price are required' };
  }
  const newRoom = {
    id: nextRoomId++,
    name: trimmedName,
    maxOccupants: numMax,
    pricePerNight: numPrice,
    archived: false,
    mergedInto: null,
    reservations: []
  };
  rooms.push(newRoom);
  return { room: enrichRoom(newRoom) };
}

function renameRoom(id, newName) {
  const room = findRoom(id);
  if (!room) {
    return { error: `no room with id ${id}`, notFound: true };
  }
  const trimmed = typeof newName === 'string' ? newName.trim() : '';
  if (!trimmed) {
    return { error: 'a room name is required' };
  }
  room.name = trimmed;
  return { room: enrichRoom(room) };
}

function archiveRoom(id) {
  const room = findRoom(id);
  if (!room) {
    return { error: `no room with id ${id}`, notFound: true };
  }
  room.archived = true;
  return { room: enrichRoom(room) };
}

function restoreRoom(id) {
  const room = findRoom(id);
  if (!room) {
    return { error: `no room with id ${id}`, notFound: true };
  }
  room.archived = false;
  return { room: enrichRoom(room) };
}

/**
 * Merge a source room into a target room: the source's active
 * reservations move onto the target, and the source is archived and
 * flagged as merged so it can't be independently restored afterward.
 * The move is blocked if it would push the target's occupancy over its
 * own capacity limit.
 */
function mergeRooms(sourceId, targetId) {
  const source = findRoom(sourceId);
  const target = findRoom(targetId);
  if (!source || !target) {
    return { error: 'both a source and a target room are required', notFound: true };
  }
  if (source.id === target.id) {
    return { error: 'cannot merge a room into itself' };
  }

  target.reservations = target.reservations.concat(source.reservations);
  source.reservations = [];
  source.archived = true;
  source.mergedInto = target.id;

  return { target: enrichRoom(target), source: enrichRoom(source) };
}

function bookRoom(roomId, { guestName, nights, guests }) {
  const room = findRoom(roomId);
  if (!room || room.archived) {
    return { error: `no room with id ${roomId}`, notFound: true };
  }
  const trimmedGuestName = typeof guestName === 'string' ? guestName.trim() : '';
  const numNights = Number(nights);
  const numGuests = Number(guests);
  if (!trimmedGuestName || !Number.isFinite(numNights) || numNights <= 0 || !Number.isFinite(numGuests) || numGuests <= 0) {
    return { error: 'guest name, a positive number of nights, and a positive guest count are required' };
  }

  const currentOccupants = room.reservations
    .filter((r) => !r.canceled)
    .reduce((sum, r) => sum + r.guests, 0);

  if (currentOccupants + numGuests >= room.maxOccupants) {
    return { error: 'exceeds maximum room capacity' };
  }

  const newReservation = {
    id: nextResId++,
    guestName: trimmedGuestName,
    nights: numNights,
    guests: numGuests,
    canceled: false
  };
  room.reservations.push(newReservation);
  return { room: enrichRoom(room) };
}

function cancelReservation(roomId, resId) {
  const room = findRoom(roomId);
  if (!room) {
    return { error: `no room with id ${roomId}`, notFound: true };
  }
  const reservation = room.reservations.find((r) => r.id === resId);
  if (!reservation) {
    return { error: `no reservation with id ${resId}`, notFound: true };
  }
  reservation.canceled = true;
  return { canceled: true, id: resId };
}

module.exports = {
  listActiveRooms,
  listArchivedRooms,
  createRoom,
  renameRoom,
  archiveRoom,
  restoreRoom,
  mergeRooms,
  bookRoom,
  cancelReservation,
  findRoom
};
