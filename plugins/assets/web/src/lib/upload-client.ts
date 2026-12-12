import { UploadClient } from '@dfs/ui/lib/upload-client'
import { appUrl } from './app-url'

export const uploadClient = new UploadClient(appUrl(''))
