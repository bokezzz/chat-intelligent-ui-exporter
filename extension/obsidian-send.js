// Send to Obsidian (prototype). obsidian.html is a tab the panel opens: it receives the
// Markdown and every file of the ZIP export from the ChatGPT tab over a port, then writes them
// into the vault folder the user authorized once (File System Access API), in the same layout
// as the ZIP: <folder>/<title>/<title>.md beside assets/, ui/ and files/, so no link changes.
// Images are read on chatgpt.com while the user is signed in; nothing goes over the network
// here and no Obsidian plugin is needed. The panel loads this file too, for the sending side.
(function(root) {
  'use strict';
  const I18n = root.ChatExportI18n || (typeof module !== 'undefined' ? require('./i18n.js') : null), t = (...a) => I18n.t(...a);
  // Raw bytes per port message; base64 makes it about a third larger, well below Chrome's
  // 64 MB message limit.
  const CHUNK = 4 * 1024 * 1024;
  const DB = 'chat-export-obsidian', STORE = 'kv';

  // One file or folder name that Windows and Chrome both accept. Chrome's check (File System
  // Access, like net::IsSafePortablePathComponent) refuses with "Name is not allowed": control and
  // format characters (the invisible zero-width joiner in Malayalam, Arabic or emoji titles), `~`,
  // a trailing dot or space, device names and the .lnk / .local endings. Only the file and folder
  // names change; the title inside the note stays as ChatGPT wrote it. At most 90 characters, the
  // panel's file name rule, counted so an emoji is never cut in half.
  function safeSegment(name, fallback = '_') {
    let s = String(name ?? '').replace(/[\p{Cc}\p{Cf}\p{Cs}]|[\uFDD0-\uFDEF\uFFFE\uFFFF]/gu, '').replace(/~/g, '～').replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, ' ').trim();
    s = Array.from(s).slice(0, 90).join('').replace(/[ .]+$/, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s = `_${s}`;
    if (/\.(lnk|local)$/i.test(s)) s += '_';
    return s && s !== '.' && s !== '..' ? s : fallback;
  }
  // If Chrome still refuses a name: letters, digits, marks and plain punctuation only.
  const plainSegment = (name, fallback) => safeSegment(Array.from(String(name ?? '')).map(c => /[\p{L}\p{M}\p{N} _\-.,()（），。、·]/u.test(c) ? c : '_').join('').replace(/_+/g, '_'), fallback);
  // A relative path ("Inbox/ChatGPT", "assets/x.png"): split on either slash, empty, "." and
  // ".." parts dropped so nothing lands outside the chosen folder.
  function safePath(path) {
    return String(path ?? '').replace(/\\/g, '/').split('/').map(p => p.trim()).filter(p => p && p !== '.' && p !== '..').map(p => safeSegment(p));
  }
  // "名字", "名字 2", "名字 3"…: the first that taken() says is free.
  async function uniqueName(base, taken) {
    for (let n = 1; n < 1000; n++) {const name = n === 1 ? base : `${base} ${n}`;if (!(await taken(name))) return name;}
    throw Error(t('obs.tooMany'));
  }
  function toBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }
  const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  // Opens the note in Obsidian. The chosen folder can be anywhere in the vault, and the page cannot
  // see the path above it, so the note is opened by its name in the vault Obsidian has open
  // (Obsidian finds a bare name as it finds a link). When the folder is the vault itself, its
  // name and the full path are known and given.
  const obsidianUrl = (note, vault, path) => vault
    ? `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(path)}`
    : `obsidian://open?file=${encodeURIComponent(note)}`;

  // Sending side (panel, chatgpt.com): the note, a list of files, then each file in chunks.
  async function sendJob(port, job) {
    const files = job.files.filter(f => f.blob);
    port.postMessage({type: 'meta', meta: job.meta, md: job.md, files: files.map(f => ({path: f.path, type: f.blob.type, size: f.blob.size}))});
    for (let index = 0; index < files.length; index++) {
      const blob = files[index].blob;
      for (let offset = 0; offset < blob.size; offset += CHUNK)
        port.postMessage({type: 'chunk', index, data: toBase64(new Uint8Array(await blob.slice(offset, offset + CHUNK).arrayBuffer()))});
    }
    port.postMessage({type: 'end'});
  }
  // Receiving side: collects the messages above; returns the job once 'end' arrives and every
  // file has the size the sender announced.
  function receiver() {
    let head = null;const parts = [];
    return message => {
      if (message?.type === 'meta') {head = message;head.files.forEach((_, i) => parts[i] = []);return null;}
      if (!head) throw Error(t('obs.noMeta'));
      if (message.type === 'chunk') {parts[message.index].push(fromBase64(message.data));return null;}
      if (message.type !== 'end') return null;
      const files = head.files.map((f, i) => ({path: f.path, blob: new Blob(parts[i], {type: f.type})}));
      const short = files.find((f, i) => f.blob.size !== head.files[i].size);
      if (short) throw Error(t('obs.short', short.path));
      return {meta: head.meta, md: head.md, files};
    };
  }

  // Writes the note and its files under <folder>/<title>/. Returns the note's path inside the
  // chosen folder.
  async function writeJob(vault, folder, job, log = () => {}) {
    let dir = vault;
    for (const part of safePath(folder)) dir = await dir.getDirectoryHandle(part, {create: true});
    const exists = async name => {try {await dir.getDirectoryHandle(name);return true;} catch {return false;}};
    // The title as the folder's name; if Chrome refuses it anyway (a TypeError), a plainer one.
    const bases = [safeSegment(job.meta?.title, 'ChatGPT'), plainSegment(job.meta?.title, 'ChatGPT')];let name, home;
    for (let i = 0; i < bases.length; i++) {
      name = await uniqueName(bases[i], exists);
      try {home = await dir.getDirectoryHandle(name, {create: true});break;}
      catch (e) {if (e?.name !== 'TypeError' || i === bases.length - 1) throw e;log(t('obs.badName', name));}
    }
    const write = async (parent, file, blob) => {const writable = await (await parent.getFileHandle(file, {create: true})).createWritable();await writable.write(blob);await writable.close();};
    await write(home, `${name}.md`, new Blob([job.md], {type: 'text/markdown'}));
    let bytes = job.md.length;const renamed = [];
    for (const f of job.files) {
      const parts = safePath(f.path);
      if (!parts.length) continue;
      if (parts.join('/') !== f.path) renamed.push(`${f.path} → ${parts.join('/')}`);
      let parent = home;
      for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part, {create: true});
      await write(parent, parts.at(-1), f.blob);bytes += f.blob.size;log(t('obs.wrote', parts.join('/'), (f.blob.size / 1024).toFixed(0)));
    }
    return {name, notePath: [...safePath(folder), name, `${name}.md`].join('/'), files: job.files.length, bytes, renamed};
  }

  // Stable folder name for auto-sync: binds a conversation_id to one directory so repeated syncs
  // always overwrite in place instead of creating "title 2", "title 3", ...
  function syncFolderName(meta = {}) {
    if (meta.folderName) return safeSegment(meta.folderName, 'ChatGPT');
    const rawId = String(meta.conversationId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const suffix = rawId ? rawId.slice(0, 8) : '';
    const title = safeSegment(meta.title, 'ChatGPT');
    if (!suffix) return title;
    const base = Array.from(title).slice(0, 78).join('').replace(/[ .]+$/, '') || 'ChatGPT';
    return safeSegment(`${base} (${suffix})`, suffix);
  }
  async function readJsonFile(dir, name) {
    try {
      const handle = await dir.getFileHandle(name);
      const file = await handle.getFile();
      return JSON.parse(await file.text());
    } catch {return null;}
  }
  async function getDirByPath(root, parts, create = false) {
    let dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, {create});
    return dir;
  }
  // Recursively copies all files/subfolders from srcDir into dstDir (used when migrating a synced chat).
  async function copyDirRecursive(srcDir, dstDir) {
    if (typeof srcDir?.entries !== 'function') return;
    for await (const [entryName, handle] of srcDir.entries()) {
      if (handle.kind === 'directory') {
        const subDst = await dstDir.getDirectoryHandle(entryName, {create: true});
        await copyDirRecursive(handle, subDst);
      } else if (handle.kind === 'file') {
        const file = await handle.getFile();
        const writable = await (await dstDir.getFileHandle(entryName, {create: true})).createWritable();
        await writable.write(file);
        await writable.close();
      }
    }
  }
  async function removeDirIfExists(root, parentParts, folderName) {
    if (!folderName) return false;
    try {
      const parent = await getDirByPath(root, parentParts, false);
      if (typeof parent.removeEntry === 'function') {
        await parent.removeEntry(folderName, {recursive: true});
        return true;
      }
    } catch {}
    return false;
  }
  // Recursively scans <vault>/<baseSubfolder> and returns ONLY category subfolder paths
  // (all nesting levels, never files, never archived conversation folders or assets/ui/files),
  // plus recovered conversation_id -> folder/category bindings from metadata.json.
  async function scanSyncRoot(vault, baseSubfolder = 'ChatGPT-Raw') {
    const baseParts = safePath(baseSubfolder || 'ChatGPT-Raw');
    const baseStr = baseParts.join('/');
    const categories = [];
    const bindings = {};
    let rootDir;
    try {rootDir = await getDirByPath(vault, baseParts, false);} catch {return {categories, bindings};}
    const SKIP = new Set(['assets', 'ui', 'files']);
    async function walk(dir, relParts) {
      if (typeof dir?.entries !== 'function') return;
      const subdirs = [];
      let hasMeta = false, hasConv = false;
      for await (const [entryName, handle] of dir.entries()) {
        if (handle.kind === 'file') {
          if (entryName === 'metadata.json') hasMeta = true;
          else if (entryName === 'conversation.md') hasConv = true;
        } else if (handle.kind === 'directory') {
          if (!entryName.startsWith('.') && !SKIP.has(entryName)) subdirs.push([entryName, handle]);
        }
      }
      // A directory containing metadata.json or conversation.md is an archived chat folder, not a category.
      if (relParts.length > 0 && (hasMeta || hasConv)) {
        if (hasMeta) {
          const meta = await readJsonFile(dir, 'metadata.json');
          if (meta?.conversation_id) {
            const catParts = relParts.slice(0, -1);
            const cat = catParts.join('/');
            const folderName = relParts[relParts.length - 1];
            const subfolder = cat ? `${baseStr}/${cat}` : baseStr;
            bindings[meta.conversation_id] = {
              conversationId: meta.conversation_id,
              title: meta.title || folderName,
              sourceUrl: meta.source_url || '',
              folderName,
              category: cat,
              subfolder,
              path: [...baseParts, ...relParts, 'conversation.md'].join('/'),
              syncedAt: meta.synced_at || '',
              updatedAt: meta.updated_at || '',
              syncVersion: Number(meta.sync_version) || 1,
              contentHash: meta.content_hash || '',
              messageCount: Number(meta.message_count) || 0,
              status: 'synced',
              error: '',
            };
          }
        }
        return;
      }
      if (relParts.length > 0) categories.push(relParts.join('/'));
      for (const [subName, subHandle] of subdirs) {
        await walk(subHandle, [...relParts, subName]);
      }
    }
    await walk(rootDir, []);
    categories.sort((a, b) => a.localeCompare(b));
    return {categories, bindings};
  }
  async function persistScanResult(scan, replaceCategories = false, {removeCid = '', pruneMissing = false} = {}) {
    try {
      const area = chrome?.storage?.local;
      if (!area) return;
      const cur = await area.get(['chatExportSyncCategories', 'chatExportSyncChatCategory', 'chatExportSyncState', 'chatExportSyncTracked']) || {};
      const nextCats = replaceCategories
        ? [...scan.categories]
        : [...new Set([...(Array.isArray(cur.chatExportSyncCategories) ? cur.chatExportSyncCategories : []), ...scan.categories])].sort((a, b) => a.localeCompare(b));
      const nextChatCat = {...(cur.chatExportSyncChatCategory || {})};
      const nextState = {...(cur.chatExportSyncState || {})};
      const nextTracked = {...(cur.chatExportSyncTracked || {})};
      if (removeCid) {
        delete nextState[removeCid];
        delete nextChatCat[removeCid];
        delete nextTracked[removeCid];
      }
      if (pruneMissing) {
        for (const cid of Object.keys(nextState)) {
          if (nextState[cid]?.folderName && !scan.bindings?.[cid]) {
            delete nextState[cid];
            delete nextChatCat[cid];
          }
        }
      }
      for (const [cid, b] of Object.entries(scan.bindings || {})) {
        if (b.category) nextChatCat[cid] = b.category;
        else delete nextChatCat[cid];
        nextState[cid] = {...(nextState[cid] || {}), ...b};
      }
      await area.set({
        chatExportSyncCategories: nextCats,
        chatExportSyncChatCategory: nextChatCat,
        chatExportSyncState: nextState,
        chatExportSyncTracked: nextTracked,
      });
    } catch {}
  }
  // Deletes a synced conversation folder (when folderName is given) or an entire category directory
  // (when folderName is empty and subfolder points to the category directory).
  async function deleteSyncFolder(vault, {subfolder = '', folderName = ''} = {}) {
    const subParts = safePath(subfolder);
    const safeName = safeSegment(folderName, '');
    if (safeName) {
      const deleted = await removeDirIfExists(vault, subParts, safeName);
      return {deleted, path: [...subParts, safeName].join('/')};
    }
    if (subParts.length < 2) return {deleted: false, path: subParts.join('/')};
    const deleted = await removeDirIfExists(vault, subParts.slice(0, -1), subParts.at(-1));
    return {deleted, path: subParts.join('/')};
  }
  // Moves an existing synced conversation folder from oldSubfolder/folderName to newSubfolder/folderName,
  // updates metadata.json inside the moved folder, and removes the old folder.
  async function moveSyncFolder(vault, {fromSubfolder = '', toSubfolder = '', folderName = '', category = ''} = {}) {
    const fromParts = safePath(fromSubfolder), toParts = safePath(toSubfolder);
    const safeName = safeSegment(folderName, '');
    if (!safeName || fromParts.join('/') === toParts.join('/')) {
      return {moved: false, folderName: safeName, notePath: [...toParts, safeName, 'conversation.md'].join('/')};
    }
    const oldParent = await getDirByPath(vault, fromParts, false);
    const oldDir = await oldParent.getDirectoryHandle(safeName, {create: false});
    const newParent = await getDirByPath(vault, toParts, true);
    const newDir = await newParent.getDirectoryHandle(safeName, {create: true});
    await copyDirRecursive(oldDir, newDir);
    const existing = await readJsonFile(newDir, 'metadata.json');
    if (existing) {
      const updated = {
        ...existing,
        category: safePath(category).join('/'),
        relative_path: [...toParts, safeName, 'conversation.md'].join('/'),
        synced_at: new Date().toISOString(),
      };
      const writable = await (await newDir.getFileHandle('metadata.json', {create: true})).createWritable();
      await writable.write(new Blob([JSON.stringify(updated, null, 2)], {type: 'application/json'}));
      await writable.close();
    }
    await removeDirIfExists(vault, fromParts, safeName);
    return {moved: true, folderName: safeName, notePath: [...toParts, safeName, 'conversation.md'].join('/'), metadata: existing || null};
  }
  // Incremental auto-sync write: updates <folder>/<syncFolder>/conversation.md + metadata.json +
  // assets/, ui/, files/ in place. Supports migrating from meta.previousSubfolder when the user moves
  // a conversation into a different category subfolder.
  async function writeSyncJob(vault, folder, job, log = () => {}) {
    const meta = job.meta || {};
    const subParts = safePath(folder || meta.subfolder || '');
    const prevParts = meta.previousSubfolder ? safePath(meta.previousSubfolder) : subParts;
    const prevFolderName = meta.previousFolderName || meta.folderName || '';
    let dir = await getDirByPath(vault, subParts, true);
    const candidates = [syncFolderName(meta), plainSegment(syncFolderName(meta), safeSegment(meta.conversationId, 'ChatGPT'))];
    let name, home;
    for (let i = 0; i < candidates.length; i++) {
      name = candidates[i];
      try {home = await dir.getDirectoryHandle(name, {create: true});break;}
      catch (e) {if (e?.name !== 'TypeError' || i === candidates.length - 1) throw e;log(t('obs.badName', name));}
    }
    const isMigrating = !!(prevFolderName && (prevParts.join('/') !== subParts.join('/') || prevFolderName !== name));
    // If migrating to a new subfolder or renaming the folder after a title change, copy existing files first.
    let existing = await readJsonFile(home, 'metadata.json');
    if (isMigrating) {
      try {
        const oldParent = await getDirByPath(vault, prevParts, false);
        const oldDir = await oldParent.getDirectoryHandle(prevFolderName, {create: false});
        if (!existing) existing = await readJsonFile(oldDir, 'metadata.json');
        await copyDirRecursive(oldDir, home);
      } catch {}
    }
    const force = !!meta.force || isMigrating;
    if (!force && existing && meta.conversationId && existing.conversation_id === meta.conversationId) {
      const oldUpdated = existing.updated_at ? Date.parse(existing.updated_at) : 0;
      const newUpdated = meta.updatedAt ? Date.parse(meta.updatedAt) : 0;
      if (oldUpdated && newUpdated && oldUpdated > newUpdated) {
        return {name, notePath: [...subParts, name, 'conversation.md'].join('/'), files: 0, bytes: 0, renamed: [], skipped: 'stale', metadata: existing};
      }
      if (existing.content_hash && meta.contentHash && existing.content_hash === meta.contentHash) {
        return {name, notePath: [...subParts, name, 'conversation.md'].join('/'), files: 0, bytes: 0, renamed: [], skipped: 'unchanged', metadata: existing};
      }
    }
    const write = async (parent, file, blob) => {
      const writable = await (await parent.getFileHandle(file, {create: true})).createWritable();
      await writable.write(blob);
      await writable.close();
    };
    const syncedAt = meta.exportedAt || new Date().toISOString();
    const syncVersion = (Number(existing?.sync_version) || 0) + 1;
    const assetsCount = job.files.filter(f => safePath(f.path)[0] === 'assets').length;
    const uiCount = job.files.filter(f => safePath(f.path)[0] === 'ui').length;
    const filesCount = job.files.filter(f => safePath(f.path)[0] === 'files').length;
    const notePath = [...subParts, name, 'conversation.md'].join('/');
    const metadata = {
      schema_version: 1,
      conversation_id: meta.conversationId || '',
      title: meta.rawTitle || meta.title || 'ChatGPT',
      source_url: meta.source || '',
      category: safePath(meta.category || '').join('/'),
      relative_path: notePath,
      created_at: meta.createdAt || existing?.created_at || syncedAt,
      updated_at: meta.updatedAt || syncedAt,
      synced_at: syncedAt,
      sync_version: syncVersion,
      content_hash: meta.contentHash || '',
      message_count: Number(meta.messageCount) || 0,
      message_ids: Array.isArray(meta.messageIds) ? meta.messageIds : [],
      assets_count: assetsCount,
      ui_count: uiCount,
      files_count: filesCount,
      exporter_version: meta.version || '',
      folder_name: name,
    };
    await write(home, 'conversation.md', new Blob([job.md], {type: 'text/markdown'}));
    let bytes = job.md.length;const renamed = [];
    for (const f of job.files) {
      const parts = safePath(f.path);
      if (!parts.length) continue;
      if (parts.join('/') !== f.path) renamed.push(`${f.path} → ${parts.join('/')}`);
      let parent = home;
      for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part, {create: true});
      await write(parent, parts.at(-1), f.blob);bytes += f.blob.size;log(t('obs.wrote', parts.join('/'), (f.blob.size / 1024).toFixed(0)));
    }
    const metaJson = JSON.stringify(metadata, null, 2);
    await write(home, 'metadata.json', new Blob([metaJson], {type: 'application/json'}));
    bytes += metaJson.length;
    let migratedFrom = null;
    if (isMigrating) {
      const removed = await removeDirIfExists(vault, prevParts, prevFolderName);
      if (removed) migratedFrom = [...prevParts, prevFolderName].join('/');
    }
    return {name, notePath, files: job.files.length, bytes, renamed, skipped: null, migratedFrom, metadata};
  }

  // The chosen folder's handle lives in this extension's IndexedDB; handles cannot go into
  // chrome.storage. (The key is still 'vault' so a folder picked in 0.11.8–0.11.10 is kept.)
  function db(mode, use) {
    return new Promise((ok, fail) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {const tx = open.result.transaction(STORE, mode), request = use(tx.objectStore(STORE));
        tx.oncomplete = () => {open.result.close();ok(request.result);};tx.onerror = () => fail(tx.error);};
    });
  }
  const loadVault = () => db('readonly', s => s.get('vault'));
  const saveVault = handle => db('readwrite', s => s.put(handle, 'vault'));
  const isVault = async handle => {try {await handle.getDirectoryHandle('.obsidian');return true;} catch {return false;}};

  // Installs or updates the bundled companion plugin into <Vault>/.obsidian/plugins/pure-capsule-companion/
  // and registers it inside .obsidian/community-plugins.json if not already listed.
  async function installCompanionPlugin(vault, files = {}) {
    if (!(await isVault(vault))) throw Error(t('obs.pluginNeedVaultRoot'));
    const obsDir = await vault.getDirectoryHandle('.obsidian', {create: false});
    const pluginsDir = await obsDir.getDirectoryHandle('plugins', {create: true});
    const pluginId = 'pure-capsule-companion';
    const targetDir = await pluginsDir.getDirectoryHandle(pluginId, {create: true});
    const writeText = async (dir, name, text, mime = 'text/plain') => {
      const writable = await (await dir.getFileHandle(name, {create: true})).createWritable();
      await writable.write(new Blob([String(text ?? '')], {type: mime}));
      await writable.close();
    };
    for (const [name, content] of Object.entries(files)) {
      const mime = name.endsWith('.json') ? 'application/json' : name.endsWith('.css') ? 'text/css' : 'text/javascript';
      await writeText(targetDir, name, content, mime);
    }
    let enabledList = await readJsonFile(obsDir, 'community-plugins.json');
    let autoRegistered = false;
    if (Array.isArray(enabledList)) {
      if (!enabledList.includes(pluginId)) {
        enabledList = [...enabledList, pluginId];
        await writeText(obsDir, 'community-plugins.json', JSON.stringify(enabledList, null, 2), 'application/json');
        autoRegistered = true;
      }
    } else if (enabledList === null) {
      await writeText(obsDir, 'community-plugins.json', JSON.stringify([pluginId], null, 2), 'application/json');
      autoRegistered = true;
    }
    return {pluginId, path: `.obsidian/plugins/${pluginId}`, autoRegistered};
  }

  // The relay tab opens in the background. It comes to the front only when it needs a click: the
  // first time (choose a folder) and when Chrome asks again to allow writing. Otherwise it writes,
  // tells the ChatGPT tab (which opens the note in Obsidian) and closes itself.
  // The folder's name goes into the shared settings (obsidianFolder), which the toolbar panel, the
  // settings tab and the sidebar show under Obsidian → 笔记文件夹.
  const remember = name => {try {chrome.storage?.local?.get('obsidianFolder', v => {if (v?.obsidianFolder !== name) chrome.storage.local.set({obsidianFolder: name});});} catch {}};
  function boot(doc) {
    const $ = id => doc.getElementById(id), win = doc.defaultView, started = performance.now();
    // The shared look (ui-kit.js). Extension pages run no inline scripts, so it is added here.
    const UI = root.ChatExportUI;
    if (UI) {doc.head.insertAdjacentHTML('beforeend', `<style>${UI.css}</style>`);doc.querySelector('.logo').innerHTML = UI.icon('gem');}
    I18n.fill(doc);doc.title = t('obs.title');
    const scheme = win.matchMedia?.('(prefers-color-scheme: dark)'), theme = () => doc.body.classList.toggle('dark', !!scheme?.matches);
    theme();scheme?.addEventListener?.('change', theme);
    const say = (text, warn = false) => {$('status').textContent = text;$('status').className = warn ? 'warn' : '';};
    const log = text => {$('log').textContent += `${((performance.now() - started) / 1000).toFixed(2)}s  ${text}\n`;};
    const show = (...ids) => ['pick', 'grant', 'write', 'open', 'repick'].forEach(id => $(id).hidden = !ids.includes(id));
    // A second line under the status: what to do, with the words to look for in bold.
    const hint = html => {$('hint').hidden = !html;$('hint').innerHTML = html || '';};
    // Where the note goes: the chosen folder (the page cannot see the path above it), then the
    // note's own folder, in a grey box (a path); words that are not a path go without it.
    // A saved note's path opens the note in Obsidian; a folder cannot be opened from the browser.
    const dest = (text, path = true, url = '') => {const d = $('dest');d.textContent = text;d.classList.toggle('chip', path);d.classList.toggle('link', !!url);
      d.title = url ? t('obs.openNote') : '';d.onclick = url ? () => {win.location.href = url;} : null;};
    const front = async () => {try {const tab = await chrome.tabs.getCurrent();if (tab) await chrome.tabs.update(tab.id, {active: true});} catch {}};
    try {$('version').textContent = `v${chrome.runtime.getManifest().version}`;} catch {}
    const params = new URLSearchParams(win.location.search), tabId = Number(params.get('tab')), jobId = params.get('job');
    const isSyncParam = params.get('sync') === '1';
    const isScan = params.get('scan') === '1', isMkdir = params.get('mkdir') === '1', isMove = params.get('move') === '1', isDelete = params.get('delete') === '1', isInstallPlugin = params.get('installPlugin') === '1';
    const scanBase = params.get('base') || 'ChatGPT-Raw', mkdirCat = params.get('cat') || '';
    const moveFrom = params.get('from') || '', moveTo = params.get('to') || '', moveFolder = params.get('folder') || '';
    const delKind = params.get('kind') || 'chat', delSub = params.get('sub') || '', delCid = params.get('cid') || '';
    // ?setup: opened from the panel's 更改笔记文件夹 to see or change the folder; nothing is sent.
    const setup = params.has('setup');let changed = false;
    if (!setup && !isScan && !isMkdir && !isMove && !isDelete && !isInstallPlugin && (!tabId || !jobId)) {say(t('obs.alone'), true);return;}

    let job = null, folder = null, port = null, done = false;
    const isSilentSync = () => !!(job?.meta?.mode === 'sync' && !job?.meta?.interactive) || (isSyncParam && !job);
    const notifyGranted = () => {try {chrome.runtime?.sendMessage?.({type: 'sync:permissionGranted'}).catch?.(() => {});} catch {}};
    // Before writing: the note's path as it will be (a second copy gets 「 2」); after: as written.
    // A folder alone ends in 「 /」 so it too reads as a path.
    const notePath = () => {
      if (!job) return ' /';
      if (job.meta?.mode === 'sync') {
        const sub = safePath(job.meta.subfolder || ''), name = syncFolderName(job.meta);
        return ` / ${[...sub, name, 'conversation.md'].join(' / ')}`;
      }
      const name = safeSegment(job?.meta?.title, 'ChatGPT');return ` / ${name} / ${name}.md`;
    };
    async function refresh() {
      folder = await loadVault().catch(() => null);
      if (!folder) {
        dest(t('obs.noFolder'), false);show('pick');
        if (setup) {say(t('obs.setupNone'));hint(t('obs.setupHint'));}
        else if (isScan || isMkdir || isMove || isDelete || isInstallPlugin) {say(t('obs.firstUse'));hint(t('obs.firstHint'));front();}
        else if (job) {
          if (isSilentSync()) {
            if (port) port.postMessage({type: 'need_permission', reason: 'pick'});
            setTimeout(() => win.close(), 200);
            return;
          }
          say(t('obs.firstUse'));hint(t('obs.firstHint'));front();
        }
        else say(t('obs.receiving'));
        return;
      }
      const perm = await folder.queryPermission({mode: 'readwrite'});
      dest(`${folder.name}${notePath()}`);remember(folder.name);
      log(t('obs.permState', perm));
      if (isInstallPlugin) {
        if (perm === 'granted') {
          try {
            const loadAsset = async rel => {
              const res = await win.fetch(chrome.runtime.getURL(rel));
              if (!res.ok) throw Error(`Failed to read ${rel}`);
              return res.text();
            };
            const [manifestJson, mainJs, stylesCss, dilRenderJs] = await Promise.all([
              loadAsset('obsidian-plugin/manifest.json'),
              loadAsset('obsidian-plugin/main.js'),
              loadAsset('obsidian-plugin/styles.css'),
              loadAsset('dil-render.js'),
            ]);
            const res = await installCompanionPlugin(folder, {
              'manifest.json': manifestJson,
              'main.js': mainJs,
              'styles.css': stylesCss,
              'dil-render.js': dilRenderJs,
            });
            dest(`${folder.name} / ${res.path}`, true);
            show('repick');hint('');
            say(t('obs.pluginInstalled', folder.name));
          } catch (e) {
            show('repick');front();
            say(t('obs.writeFailed', e?.message || e), true);
          }
        } else {
          show('grant', 'repick');front();
          say(t('obs.needGrant', folder.name));hint(t('obs.grantHint'));
        }
        return;
      }
      if (isDelete) {
        if (perm === 'granted') {
          try {
            if (delKind === 'dir') {
              const targetSub = [...safePath(scanBase), ...safePath(mkdirCat)].join('/');
              await deleteSyncFolder(folder, {subfolder: targetSub});
              const scan = await scanSyncRoot(folder, scanBase);
              await persistScanResult(scan, true, {pruneMissing: true});
            } else {
              await deleteSyncFolder(folder, {subfolder: delSub, folderName: moveFolder});
              const scan = await scanSyncRoot(folder, scanBase);
              await persistScanResult(scan, false, {removeCid: delCid, pruneMissing: true});
            }
            say(t('status.syncDeleted'));
            setTimeout(() => win.close(), 150);
          } catch (e) {say(t('obs.writeFailed', e?.message || e), true);front();}
        } else {
          show('grant', 'repick');front();
          say(t('obs.needGrant', folder.name));hint(t('obs.grantHint'));
        }
        return;
      }
      if (isMove) {
        if (perm === 'granted') {
          try {
            await moveSyncFolder(folder, {fromSubfolder: moveFrom, toSubfolder: moveTo, folderName: moveFolder, category: mkdirCat});
            const scan = await scanSyncRoot(folder, scanBase);
            await persistScanResult(scan, false);
            say(t('status.syncMigrated', moveTo));
            setTimeout(() => win.close(), 150);
          } catch (e) {say(t('obs.writeFailed', e?.message || e), true);front();}
        } else {
          show('grant', 'repick');front();
          say(t('obs.needGrant', folder.name));hint(t('obs.grantHint'));
        }
        return;
      }
      if (isMkdir) {
        if (perm === 'granted') {
          try {
            const fullParts = [...safePath(scanBase), ...safePath(mkdirCat)];
            if (fullParts.length) await getDirByPath(folder, fullParts, true);
            const scan = await scanSyncRoot(folder, scanBase);
            await persistScanResult(scan, false);
            say(t('status.syncScanned', scan.categories.length));
            setTimeout(() => win.close(), 150);
          } catch (e) {say(t('obs.writeFailed', e?.message || e), true);front();}
        } else {
          show('grant', 'repick');front();
          say(t('obs.needGrant', folder.name));hint(t('obs.grantHint'));
        }
        return;
      }
      if (isScan) {
        if (perm === 'granted') {
          try {
            const scan = await scanSyncRoot(folder, scanBase);
            await persistScanResult(scan, true, {pruneMissing: true});
            say(t('status.syncScanned', scan.categories.length));
            setTimeout(() => win.close(), 150);
          } catch (e) {say(t('obs.writeFailed', e?.message || e), true);front();}
        } else {
          show('grant', 'repick');front();
          say(t('obs.needGrant', folder.name));hint(t('obs.grantHint'));
        }
        return;
      }
      if (setup) {
        if (perm === 'granted') {
          const base = (await chrome?.storage?.local?.get('autoSyncSubfolder').catch(() => ({})))?.autoSyncSubfolder || 'ChatGPT-Raw';
          scanSyncRoot(folder, base).then(s => persistScanResult(s, false)).catch(() => {});
          show('repick');hint('');say(changed ? t('obs.setupDone', folder.name) : t('obs.setupNow', folder.name));notifyGranted();
        }
        else {show('grant', 'repick');say(t('obs.needGrant', folder.name));hint(t('obs.grantHint'));}
        return;
      }
      if (!job) return;
      if (perm === 'granted') return write();
      if (isSilentSync()) {
        if (port) port.postMessage({type: 'need_permission', reason: 'grant', folderName: folder.name});
        setTimeout(() => win.close(), 200);
        return;
      }
      // Chrome forgets the permission when this kind of tab closes, unless the user picks
      // 每次访问时都允许 in its prompt; say so, or it asks again for every chat.
      show('grant', 'repick');front();
      say(t('obs.needGrant', folder.name));
      hint(t('obs.grantHint'));
    }
    async function write() {
      if (done) return;
      show();hint('');say(t('obs.writing'));
      try {
        const started2 = performance.now();
        const isSync = job?.meta?.mode === 'sync';
        const result = isSync
          ? await writeSyncJob(folder, job.meta.subfolder || '', job, log)
          : await writeJob(folder, '', job, log);
        done = true;
        const url = (await isVault(folder)) ? obsidianUrl(result.name, folder.name, result.notePath) : obsidianUrl(result.name);
        const warn = result.renamed.length > 0;dest(`${folder.name} / ${result.notePath.split('/').join(' / ')}`, true, url);
        say(t('obs.saved', result.files + 1, (result.bytes / 1048576).toFixed(1), ((performance.now() - started2) / 1000).toFixed(2)) + (warn ? `\n${t('obs.renamed', result.renamed.length)}\n${result.renamed.join('\n')}` : ''), warn);
        log(t('obs.done', url));
        $('open').onclick = () => {win.location.href = url;};show('open', 'repick');
        // The ChatGPT tab opens the note; this tab closes unless there is something to read here or
        // nobody is left to open it. Silent sync never opens Obsidian automatically.
        if (isSync) {
          const base = job.meta?.baseSubfolder || (job.meta?.subfolder || 'ChatGPT-Raw').split('/')[0] || 'ChatGPT-Raw';
          await scanSyncRoot(folder, base).then(s => persistScanResult(s, false)).catch(() => {});
        }
        if (port) {
          port.postMessage({type: 'written', path: `${folder.name}/${result.notePath}`, url, silent: isSync, skipped: result.skipped || null, folderName: result.name, metadata: result.metadata || null});
          if (!warn || isSync) setTimeout(() => win.close(), isSync ? 200 : 300);
        } else if (!isSync) win.location.href = url;
      } catch (e) {
        if (port && isSilentSync()) {
          port.postMessage({type: 'error', message: e?.message || String(e)});
          setTimeout(() => win.close(), 200);
          return;
        }
        say(t('obs.writeFailed', e?.message || e), true);log(String(e?.stack || e));show('write', 'repick');front();
      }
    }
    async function pick() {
      try {
        const handle = await win.showDirectoryPicker({id: 'chat-export-vault', mode: 'readwrite', startIn: folder || 'documents'});
        log(t('obs.picked', handle.name));await saveVault(handle);changed = true;await refresh();
      } catch (e) {if (e?.name !== 'AbortError') say(t('obs.pickFailed', e?.message || e), true);}
    }
    $('pick').onclick = pick;$('repick').onclick = pick;$('write').onclick = write;
    $('grant').onclick = async () => {const perm = await folder.requestPermission({mode: 'readwrite'});log(`requestPermission → ${perm}`);if (perm === 'granted') {notifyGranted();if (job) write(); else refresh();} else refresh();};

    if (setup || isScan || isMkdir || isMove || isDelete || isInstallPlugin) {$('convLab').hidden = true;$('conv').textContent = t('obs.folderLabel');refresh();return;}
    const take = receiver();let received = 0;
    port = chrome.tabs.connect(tabId, {name: `obsidian:${jobId}`, frameId: 0});
    port.onMessage.addListener(message => {
      try {
        if (message.type === 'chunk') received += message.data.length * 3 / 4;
        if (message.type === 'meta') {$('conv').textContent = message.meta?.title || t('obs.untitled');log(t('obs.receiveStart', message.files.length, message.md.length));}
        const finished = take(message);
        if (!finished) {if (message.type === 'chunk') say(t('obs.receivingMb', (received / 1048576).toFixed(1)));return;}
        job = finished;log(t('obs.received', (received / 1048576).toFixed(1)));port.postMessage({type: 'received'});refresh();
      } catch (e) {
        if (port && isSilentSync()) {port.postMessage({type: 'error', message: e?.message || String(e)});setTimeout(() => win.close(), 200);return;}
        say(t('obs.receiveFailed', e?.message || e), true);front();
      }
    });
    port.onDisconnect.addListener(() => {port = null;if (!job) {if (isSyncParam) {setTimeout(() => win.close(), 150);return;} say(t('obs.disconnected'), true);front();}});
    refresh();
  }

  const api = {CHUNK, safeSegment, safePath, uniqueName, toBase64, fromBase64, obsidianUrl, sendJob, receiver, writeJob, syncFolderName, scanSyncRoot, moveSyncFolder, deleteSyncFolder, installCompanionPlugin, writeSyncJob, boot};
  root.ChatExportObsidian = api;
  if (typeof module !== 'undefined') module.exports = api;
  // The page shows the language picked in the settings (read first), or the browser's.
  if (root.document?.getElementById?.('dest') && root.location?.protocol === 'chrome-extension:') {
    const store = root.ChatExportSettings?.open();
    Promise.resolve(store?.ready).catch(() => {}).then(() => {I18n.setLocale(store?.values?.language || 'auto');boot(root.document);});
  }
})(globalThis);
