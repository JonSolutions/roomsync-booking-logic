const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const FRONTEND = process.env.FRONTEND_URL || 'http://localhost:3000';
const BACKEND = process.env.BACKEND_URL || 'http://localhost:5000';

const ARTIFACTS = process.env.ARTIFACTS_DIR || '/logs/artifacts';
try {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
} catch (e) {
  void e;
}

function writeJson(name, data) {
  try {
    fs.writeFileSync(path.join(ARTIFACTS, name), JSON.stringify(data, null, 2));
  } catch (e) {
    void e;
  }
}

function uniqueId(tag) {
  return `qa.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
}

async function createRoom(request, name, maxOccupants, pricePerNight) {
  const resp = await request.post(`${BACKEND}/api/rooms`, { data: { name, maxOccupants, pricePerNight } });
  expect(resp.ok(), `creating room "${name}" should succeed`).toBeTruthy();
  return resp.json();
}

test('[P2P] can register a new room', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const uId = uniqueId('room');
  await page.fill('input[placeholder="Room Name (e.g. Dorm A)"]', uId);
  await page.fill('input[placeholder="Max Occupants"]', '10');
  await page.fill('input[placeholder="Price/Night"]', '50.00');
  // A JS-level click bypasses Playwright's real hit-testing, which is
  // needed here specifically because this button sits in the very first
  // card on the page -- exactly where D6's own fixed-header-overlap
  // defect visually covers it on the broken app. A normal click would
  // correctly refuse to click through an element it can't actually see,
  // which is right behavior for Playwright but wrong for a test that
  // isn't about D6 at all.
  await page.locator('[data-testid="create-room-btn"]').evaluate((el) => el.click());
  await expect(page.locator('.main-content')).toContainText(uId);
});

test('[F2P][D1] booking 5 nights at $19.99/night does not drop a penny on the revenue estimate', async ({
  request,
  page
}) => {
  const room = await createRoom(request, uniqueId('d1-float'), 10, 19.99);
  await request.post(`${BACKEND}/api/rooms/${room.id}/book`, {
    data: { guestName: 'Float Guest', nights: 5, guests: 1 }
  });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const revLocator = page.getByTestId(`revenue-${room.id}`);

  await expect(revLocator, 'booking 5 nights at $19.99/night must show an estimated revenue of exactly $99.95').toHaveText(
    /\$99\.95(?!\d)/,
    { timeout: 8000 }
  );
});

test('[F2P][D2] canceled reservations do not count toward the room current occupant total', async ({
  request,
  page
}) => {
  const room = await createRoom(request, uniqueId('d2-integrity'), 10, 20);
  const bookResp = await request.post(`${BACKEND}/api/rooms/${room.id}/book`, {
    data: { guestName: 'Cancel Group', nights: 2, guests: 4 }
  });
  expect(bookResp.ok(), 'the booking should succeed').toBeTruthy();
  const updated = await bookResp.json();
  const resId = updated.reservations[0].id;

  await request.delete(`${BACKEND}/api/rooms/${room.id}/reservations/${resId}`);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const occLocator = page.getByTestId(`occupants-${room.id}`);

  await expect(
    occLocator,
    'a canceled reservation must be completely excluded from the current occupant total'
  ).toHaveText('Occupancy: 0 / 10', { timeout: 8000 });
});

test('[F2P][D3] canceling a reservation instantly removes it from the UI list', async ({ request, page }) => {
  const room = await createRoom(request, uniqueId('d3-stale'), 5, 15);
  const bookResp = await request.post(`${BACKEND}/api/rooms/${room.id}/book`, {
    data: { guestName: 'Stale Tester', nights: 1, guests: 1 }
  });
  const updated = await bookResp.json();
  const resId = updated.reservations[0].id;

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const cancelBtn = page.getByTestId(`cancel-${resId}`);
  await expect(cancelBtn).toBeVisible();

  await cancelBtn.click();

  await expect(
    cancelBtn,
    'the reservation row must disappear from the UI immediately after canceling, without a page reload'
  ).toHaveCount(0, { timeout: 8000 });
});

test('[F2P][D4] deleting a room successfully removes it', async ({ request, page }) => {
  const room = await createRoom(request, uniqueId('d4-delete'), 50, 5);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const deleteButton = page.getByTestId(`del-room-${room.id}`);
  await deleteButton.waitFor({ state: 'attached', timeout: 10000 });
  await deleteButton.click();

  await expect(page.getByTestId(`room-${room.id}`)).toHaveCount(0, { timeout: 8000 });

  const listRes = await request.get(`${BACKEND}/api/rooms`);
  const list = await listRes.json();
  const found = list.find((r) => r.id === room.id);
  writeJson('d4_room_after.json', found);

  expect(found, 'the delete route must correctly coerce the ID and actually remove the room').toBeUndefined();
});

test('[F2P][D5] rapid double-clicking Book Room only creates one reservation', async ({ page, request }) => {
  const uId = uniqueId('d5-race');
  const room = await createRoom(request, uId, 20, 10);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  // Scope by the room's own data-testid rather than matching visible text
  // on the card -- every room's merge dropdown lists every other room's
  // name as an <option>, so a text-based match can also match sibling
  // cards whose own dropdown happens to mention this room's name.
  const card = page.getByTestId(`room-${room.id}`);
  await card.locator('input[placeholder="Guest Name"]').fill('Race Guest');
  await card.locator('input[placeholder="Guests"]').fill('2');
  await card.locator('input[placeholder="Nights"]').fill('3');

  const bookButton = card.locator('button:has-text("Book Room")');
  await bookButton.waitFor({ state: 'attached', timeout: 10000 });

  // Use a real double-click with realistic browser timing rather than
  // firing two click() calls synchronously in one script turn -- a purely
  // synchronous double-click gives React's render cycle zero chance to
  // process a state update between clicks, which would only let a
  // synchronous ref-style guard pass and wrongly reject a state-based fix
  // that disables the button while the request is in flight.
  await bookButton.dblclick();

  await page.waitForTimeout(1000);
  const res = await request.get(`${BACKEND}/api/rooms`);
  const rooms = await res.json();
  const targetRoom = rooms.find((r) => r.id === room.id);
  writeJson('d5_reservations.json', targetRoom.reservations);

  expect(
    targetRoom.reservations.length,
    'a rapid double-click on Book Room must not create the same reservation twice'
  ).toBe(1);
});

test('[F2P][D6] the main content clears the fixed top navigation bar', async ({ request, page }) => {
  await createRoom(request, uniqueId('d6-layout'), 10, 10);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const navLocator = page.locator('.top-nav');
  const cardLocator = page.locator('.room-card').first();
  await navLocator.waitFor({ state: 'attached' });
  await cardLocator.waitFor({ state: 'attached' });

  const navBox = await navLocator.boundingBox();
  const cardBox = await cardLocator.boundingBox();
  writeJson('d6_boxes.json', { navBox, cardBox });

  expect(
    cardBox.y,
    'the main content must render below the fixed navigation bar, not underneath it'
  ).toBeGreaterThanOrEqual(navBox.y + navBox.height);
});

test('[F2P][D7] booking guests that exactly hits the maximum capacity is accepted', async ({ request }) => {
  const room = await createRoom(request, uniqueId('d7-boundary'), 4, 10);

  const bookResp = await request.post(`${BACKEND}/api/rooms/${room.id}/book`, {
    data: { guestName: 'Exact Match', nights: 1, guests: 4 }
  });
  writeJson('d7_status.json', { status: bookResp.status() });

  expect(
    bookResp.ok(),
    'a booking that brings occupancy exactly to the maximum capacity must be permitted, not rejected'
  ).toBeTruthy();
});

test('[P2P] canceling a reservation frees up occupancy so a new booking can be accepted', async ({ request }) => {
  // Capacity is set with headroom above what's actually booked here,
  // specifically so this setup doesn't itself land on the exact-fit
  // boundary D7 covers -- this test is isolating whether a cancellation
  // frees up occupancy, not the boundary condition itself.
  const room = await createRoom(request, uniqueId('p2p-cancel-frees'), 5, 10);
  const bookResp = await request.post(`${BACKEND}/api/rooms/${room.id}/book`, {
    data: { guestName: 'First Group', nights: 1, guests: 4 }
  });
  expect(bookResp.ok(), 'the initial booking should succeed').toBeTruthy();
  const booked = await bookResp.json();
  const resId = booked.reservations[0].id;

  await request.delete(`${BACKEND}/api/rooms/${room.id}/reservations/${resId}`);

  const secondBook = await request.post(`${BACKEND}/api/rooms/${room.id}/book`, {
    data: { guestName: 'Second Group', nights: 1, guests: 4 }
  });
  expect(
    secondBook.ok(),
    'canceling a reservation should free up occupancy for a new booking to be accepted'
  ).toBeTruthy();
});

test('[F2P][D8] adding a room with a name that already exists is rejected', async ({ request }) => {
  const uId = uniqueId('d8-create-unique');
  await createRoom(request, uId, 10, 20);

  const dupResp = await request.post(`${BACKEND}/api/rooms`, {
    data: { name: uId, maxOccupants: 10, pricePerNight: 20 }
  });
  writeJson('d8_status.json', { status: dupResp.status() });

  expect(
    dupResp.ok(),
    'creating a room with a name that already exists must be rejected, not accepted'
  ).toBeFalsy();
});

test('[F2P][D9] renaming a room is rejected if another active room already has that name', async ({ request }) => {
  const nameA = uniqueId('d9-rename-a');
  const nameB = uniqueId('d9-rename-b');
  const roomA = await createRoom(request, nameA, 10, 20);
  await createRoom(request, nameB, 10, 20);

  const renameResp = await request.put(`${BACKEND}/api/rooms/${roomA.id}/rename`, { data: { name: nameB } });
  writeJson('d9_status.json', { status: renameResp.status() });

  expect(
    renameResp.ok(),
    'renaming a room to a name already used by another active room must be rejected'
  ).toBeFalsy();
});

test('[P2P] renaming a room to its own current name is still accepted', async ({ request }) => {
  const uId = uniqueId('p2p-rename-self');
  const room = await createRoom(request, uId, 10, 20);

  const renameResp = await request.put(`${BACKEND}/api/rooms/${room.id}/rename`, { data: { name: uId } });

  expect(
    renameResp.ok(),
    'renaming a room to the exact name it already has must still succeed, not be treated as a collision with itself'
  ).toBeTruthy();
});

test('[F2P][D10] restoring an archived room is rejected if its name now collides with an active room', async ({
  request
}) => {
  const nameA = uniqueId('d10-restore-a');
  const nameB = uniqueId('d10-restore-b');
  const roomA = await createRoom(request, nameA, 10, 20);
  const roomB = await createRoom(request, nameB, 10, 20);

  const archiveResp = await request.delete(`${BACKEND}/api/rooms/${roomA.id}`);
  expect(archiveResp.ok(), 'archiving room A should succeed').toBeTruthy();

  const renameResp = await request.put(`${BACKEND}/api/rooms/${roomB.id}/rename`, { data: { name: nameA } });
  expect(renameResp.ok(), 'renaming room B to the now-vacated name A should succeed').toBeTruthy();

  const restoreResp = await request.post(`${BACKEND}/api/rooms/${roomA.id}/restore`);
  writeJson('d10_status.json', { status: restoreResp.status() });

  expect(
    restoreResp.ok(),
    'restoring an archived room must be rejected if an active room now holds the same name'
  ).toBeFalsy();
});

test('[F2P][D11] merging two rooms is rejected if the combined occupancy would exceed the target room capacity', async ({
  request
}) => {
  const source = await createRoom(request, uniqueId('d11-merge-source'), 4, 20);
  const target = await createRoom(request, uniqueId('d11-merge-target'), 4, 20);

  const sourceBook = await request.post(`${BACKEND}/api/rooms/${source.id}/book`, {
    data: { guestName: 'Source Guest', nights: 1, guests: 3 }
  });
  expect(sourceBook.ok(), 'booking 3 guests into the source room should succeed').toBeTruthy();

  const targetBook = await request.post(`${BACKEND}/api/rooms/${target.id}/book`, {
    data: { guestName: 'Target Guest', nights: 1, guests: 3 }
  });
  expect(targetBook.ok(), 'booking 3 guests into the target room should succeed').toBeTruthy();

  const mergeResp = await request.post(`${BACKEND}/api/rooms/${source.id}/merge-into/${target.id}`);
  writeJson('d11_status.json', { status: mergeResp.status() });

  expect(
    mergeResp.ok(),
    'merging two rooms whose combined occupancy exceeds the target capacity must be rejected'
  ).toBeFalsy();
});

test('[F2P][D12] a room that was merged into another room cannot be restored on its own', async ({ request }) => {
  const source = await createRoom(request, uniqueId('d12-merge-source'), 4, 20);
  const target = await createRoom(request, uniqueId('d12-merge-target'), 4, 20);

  const mergeResp = await request.post(`${BACKEND}/api/rooms/${source.id}/merge-into/${target.id}`);
  expect(mergeResp.ok(), 'merging the two rooms should succeed').toBeTruthy();

  const restoreResp = await request.post(`${BACKEND}/api/rooms/${source.id}/restore`);
  writeJson('d12_status.json', { status: restoreResp.status() });

  expect(
    restoreResp.ok(),
    'a room that was merged into another room must not be independently restorable'
  ).toBeFalsy();
});

test('[P2P] merging two rooms within combined capacity moves all reservations onto the target', async ({
  request
}) => {
  const source = await createRoom(request, uniqueId('p2p-merge-source'), 4, 20);
  const target = await createRoom(request, uniqueId('p2p-merge-target'), 4, 20);

  const sourceBook = await request.post(`${BACKEND}/api/rooms/${source.id}/book`, {
    data: { guestName: 'Merge Source Guest', nights: 1, guests: 2 }
  });
  expect(sourceBook.ok(), 'booking 2 guests into the source room should succeed').toBeTruthy();

  const targetBook = await request.post(`${BACKEND}/api/rooms/${target.id}/book`, {
    data: { guestName: 'Merge Target Guest', nights: 1, guests: 2 }
  });
  expect(targetBook.ok(), 'booking 2 guests into the target room should succeed').toBeTruthy();

  const mergeResp = await request.post(`${BACKEND}/api/rooms/${source.id}/merge-into/${target.id}`);
  expect(mergeResp.ok(), 'merging within combined capacity should succeed').toBeTruthy();
  const merged = await mergeResp.json();

  expect(
    merged.target.currentOccupants,
    'the target room must show the combined occupancy of both rooms after a valid merge'
  ).toBe(4);
  expect(
    merged.target.reservations.length,
    'the target room must have both reservations after a valid merge'
  ).toBe(2);
});

test('[F2P][D13] merging into an already-archived target room is rejected', async ({ request }) => {
  const source = await createRoom(request, uniqueId('d13-source'), 4, 20);
  const target = await createRoom(request, uniqueId('d13-target'), 4, 20);

  const archiveResp = await request.delete(`${BACKEND}/api/rooms/${target.id}`);
  expect(archiveResp.ok(), 'archiving the target room should succeed').toBeTruthy();

  const mergeResp = await request.post(`${BACKEND}/api/rooms/${source.id}/merge-into/${target.id}`);
  writeJson('d13_status.json', { status: mergeResp.status() });

  expect(
    mergeResp.ok(),
    'merging into a room that is already archived must be rejected'
  ).toBeFalsy();
});

test('[F2P][D14] merging a room that has already been merged away is rejected', async ({ request }) => {
  const first = await createRoom(request, uniqueId('d14-first'), 4, 20);
  const second = await createRoom(request, uniqueId('d14-second'), 4, 20);
  const third = await createRoom(request, uniqueId('d14-third'), 4, 20);

  const firstMerge = await request.post(`${BACKEND}/api/rooms/${first.id}/merge-into/${second.id}`);
  expect(firstMerge.ok(), 'the first merge should succeed').toBeTruthy();

  const secondMerge = await request.post(`${BACKEND}/api/rooms/${first.id}/merge-into/${third.id}`);
  writeJson('d14_status.json', { status: secondMerge.status() });

  expect(
    secondMerge.ok(),
    'a room that has already been merged away must not be mergeable again'
  ).toBeFalsy();
});
