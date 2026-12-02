const get = (id) => document.getElementById(id);
const editor = get('editor');
const viewer = get('viewer');
const form = get('photo-form');
const fileField = get('photo-file');
const titleField = get('photo-title');
const dateField = get('photo-date');
const storyField = get('photo-story');
const saveButton = get('save-photo');
const gallery = get('gallery');
const dates = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long' });
const urls = new Map();

let database;
let photos = [];
let viewingId;
let editingId;
let submitting = false;

function showMessage(element, message = '') {
  element.textContent = message;
  element.hidden = !message;
}

function openAlbum() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('sia-family-album', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Database is blocked'));
  });
}

function queryPhotos(mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('photos', mode);
    const request = operation(transaction.objectStore('photos'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? request.error);
  });
}

function displayDate(value) {
  return dates.format(new Date(`${value}T00:00:00`));
}

function photoCard(photo) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.className = 'photo-card';
  button.type = 'button';
  button.addEventListener('click', () => showPhoto(photo.id));

  const image = document.createElement('img');
  image.src = urls.get(photo.id);
  image.alt = '';
  image.loading = 'lazy';

  const meta = document.createElement('span');
  meta.className = 'photo-meta';
  const title = document.createElement('strong');
  title.textContent = photo.title;
  const date = document.createElement('time');
  date.dateTime = photo.date;
  date.className = 'photo-date';
  date.textContent = displayDate(photo.date);

  meta.append(title, date);
  button.append(image, meta);
  item.append(button);
  return item;
}

function renderAlbum() {
  photos.sort((first, second) => second.date.localeCompare(first.date) || second.id - first.id);
  const oldUrls = [...urls.values()];
  urls.clear();
  for (const photo of photos) {
    urls.set(photo.id, URL.createObjectURL(photo.file));
  }

  gallery.replaceChildren(...photos.map(photoCard));
  get('empty').hidden = photos.length > 0;
  get('count').textContent = `사진 ${photos.length}장`;
  oldUrls.forEach((url) => URL.revokeObjectURL(url));
}

function openEditor(photo) {
  editingId = photo?.id;
  form.reset();
  showMessage(get('form-error'));
  get('editor-title').textContent = photo ? '사진 편집' : '사진 추가';
  get('file-label').hidden = Boolean(photo);
  fileField.required = !photo;
  titleField.value = photo?.title ?? '';
  const today = new Date();
  const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60_000);
  dateField.value = photo?.date ?? localToday.toISOString().slice(0, 10);
  storyField.value = photo?.story ?? '';
  editor.showModal();
}

function showPhoto(id) {
  const photo = photos.find((item) => item.id === id);
  if (!photo) return;

  viewingId = id;
  showMessage(get('viewer-error'));
  get('viewer-title').textContent = photo.title;
  get('viewer-image').src = urls.get(photo.id);
  get('viewer-image').alt = photo.title;
  get('viewer-date').textContent = displayDate(photo.date);
  const story = get('viewer-story');
  story.hidden = !photo.story;
  story.textContent = photo.story;
  viewer.showModal();
}

async function validatePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitting) return;

  const original = photos.find((photo) => photo.id === editingId);
  const file = original?.file ?? fileField.files[0];
  const title = titleField.value.trim();
  if (!title) {
    showMessage(get('form-error'), '사진 제목을 입력해 주세요.');
    titleField.focus();
    return;
  }
  const photo = { file, title, date: dateField.value, story: storyField.value.trim() };
  if (original) photo.id = original.id;

  submitting = true;
  saveButton.disabled = true;
  showMessage(get('form-error'));
  try {
    if (!original) {
      try {
        await validatePhoto(file);
      } catch {
        showMessage(get('form-error'), '이 사진을 열 수 없어요. JPG나 PNG 파일을 골라 주세요.');
        return;
      }
    }
    photo.id = await queryPhotos('readwrite', (store) => store.put(photo));
    photos = photos.filter((item) => item.id !== photo.id);
    photos.push(photo);
    renderAlbum();
    editor.close();
    gallery.querySelector('button')?.focus();
  } catch {
    showMessage(get('form-error'), '사진을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.');
  } finally {
    submitting = false;
    saveButton.disabled = false;
  }
});

get('edit-photo').addEventListener('click', () => {
  const photo = photos.find((item) => item.id === viewingId);
  if (!photo) return;
  viewer.close();
  openEditor(photo);
});

get('delete-photo').addEventListener('click', async (event) => {
  const deleteButton = event.currentTarget;
  const id = viewingId;
  if (!window.confirm('이 사진과 이야기를 앨범에서 삭제할까요?')) return;
  deleteButton.disabled = true;
  get('edit-photo').disabled = true;
  try {
    await queryPhotos('readwrite', (store) => store.delete(id));
    if (viewingId === id && viewer.open) viewer.close();
    photos = photos.filter((photo) => photo.id !== id);
    renderAlbum();
    (gallery.querySelector('button') ?? document.querySelector('[data-add]')).focus();
  } catch {
    showMessage(get('viewer-error'), '사진을 삭제하지 못했어요. 다시 시도해 주세요.');
  } finally {
    deleteButton.disabled = false;
    get('edit-photo').disabled = false;
  }
});

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => {
    const dialog = button.closest('dialog');
    if (dialog !== editor || !submitting) dialog.close();
  });
}
editor.addEventListener('cancel', (event) => {
  if (submitting) event.preventDefault();
});

const addButtons = document.querySelectorAll('[data-add]');
for (const button of addButtons) {
  button.disabled = true;
  button.addEventListener('click', () => openEditor());
}

async function initializeAlbum() {
  try {
    database = await openAlbum();
    photos = await queryPhotos('readonly', (store) => store.getAll());
    renderAlbum();
    for (const button of addButtons) button.disabled = false;
  } catch {
    showMessage(get('storage-error'), '앨범을 열지 못했어요. 이 브라우저에서 사이트 저장 공간을 사용할 수 있는지 확인해 주세요.');
  }
}

initializeAlbum();
