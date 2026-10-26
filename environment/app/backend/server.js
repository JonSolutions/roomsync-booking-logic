const express = require('express');
const cors = require('cors');
const store = require('./store');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/rooms', (req, res) => {
  res.json(store.listActiveRooms());
});

app.get('/api/rooms/archived', (req, res) => {
  res.json(store.listArchivedRooms());
});

app.post('/api/rooms', (req, res) => {
  const result = store.createRoom(req.body);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  res.status(201).json(result.room);
});

app.put('/api/rooms/:id/rename', (req, res) => {
  const id = Number(req.params.id);
  const result = store.renameRoom(id, req.body.name);
  if (result.error) {
    return res.status(result.notFound ? 404 : 400).json({ error: result.error });
  }
  res.status(200).json(result.room);
});

app.delete('/api/rooms/:id', (req, res) => {
  const id = req.params.id;
  const result = store.archiveRoom(id);
  if (result.error) {
    return res.status(404).json({ error: result.error });
  }
  res.status(200).json({ deleted: true, id });
});

app.post('/api/rooms/:id/restore', (req, res) => {
  const id = Number(req.params.id);
  const result = store.restoreRoom(id);
  if (result.error) {
    return res.status(result.notFound ? 404 : 400).json({ error: result.error });
  }
  res.status(200).json(result.room);
});

app.post('/api/rooms/:id/merge-into/:targetId', (req, res) => {
  const sourceId = Number(req.params.id);
  const targetId = Number(req.params.targetId);
  const result = store.mergeRooms(sourceId, targetId);
  if (result.error) {
    return res.status(result.notFound ? 404 : 400).json({ error: result.error });
  }
  res.status(200).json(result);
});

app.post('/api/rooms/:id/book', (req, res) => {
  const id = Number(req.params.id);
  const result = store.bookRoom(id, req.body);
  if (result.error) {
    return res.status(result.notFound ? 404 : 400).json({ error: result.error });
  }
  res.status(201).json(result.room);
});

app.delete('/api/rooms/:rId/reservations/:resId', (req, res) => {
  const rId = Number(req.params.rId);
  const resId = Number(req.params.resId);
  const result = store.cancelReservation(rId, resId);
  if (result.error) {
    return res.status(404).json({ error: result.error });
  }
  res.status(200).json(result);
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`RoomSync backend listening on port ${PORT}`);
});

module.exports = app;
