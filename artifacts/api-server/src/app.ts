import { createApp } from './server-app';
import { readConfig } from './config';
export default createApp(readConfig());
