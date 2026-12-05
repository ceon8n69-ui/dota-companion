import log from 'electron-log/main';

log.initialize();
log.transports.file.level = 'info';
log.transports.file.maxSize = 5 * 1024 * 1024;
log.transports.console.level = process.env.NODE_ENV === 'test' ? 'warn' : 'info';

export const logger = log;
export const logFilePath = () => log.transports.file.getFile().path;
