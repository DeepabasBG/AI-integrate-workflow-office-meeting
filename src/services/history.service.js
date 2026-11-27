const config = require("../config");

const history = [];

function addRecord(record) {
  history.unshift(record);
  if (history.length > config.maxHistoryItems) history.length = config.maxHistoryItems;
  return record;
}

function listRecords() {
  return history;
}

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

module.exports = { addRecord, listRecords, createId };
