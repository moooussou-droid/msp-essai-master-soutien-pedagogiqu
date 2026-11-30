import { handleOralResourceCloud } from '../../server/oralResourceCloud.js';

export default async function handler(req, res) {
  return handleOralResourceCloud(req, res);
}
