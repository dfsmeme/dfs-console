import { bilingual } from '@dfs/contracts'

export const assetFileText = bilingual({
  zh: {
    description:
      '按素材 ID 取一份只读的原件，回本机路径，给要自己分析原件时用（如节拍、响度、剪一段听）。这份只给这个对话读，不算加入项目、不写素材清单；只要口播文字用 transcribe_asset，只看画面用 look_at_asset，定了要用进工程用 add_asset',
    assetId: '素材 ID（ast_ 开头）',
    needId: '要给 asset_id',
    noThread: '只有工作台开的对话能取原件',
    missing: (id: unknown) => `素材库里没有 ${id}`,
    unreadable: (name: unknown, reason: unknown) =>
      `读不到「${name}」的原件（${reason}）：素材库里的文件不在或打不开。请负责人在素材库里看看这个素材；原件真的没了才需要重新上传`,
    failed: (name: unknown, reason: unknown) => `「${name}」的原件没放好（${reason}）。用同样的参数再调一次`,
    done: (name: unknown, file: unknown) =>
      `「${name}」的原件（只读）：${file}\n只给这个对话读；要改先拷到工程里，不算加入项目`,
  },
  en: {
    description:
      'Get a read-only copy of an asset original by asset ID and return its local path, for analysing the original yourself (beats, loudness, cutting a part to listen to). Only this chat can read it; it does not add the asset to the project or write the asset manifest. For spoken text use transcribe_asset, to see the picture use look_at_asset, and once decided to use it in the project use add_asset',
    assetId: 'Asset ID (starts with ast_)',
    needId: 'Give asset_id',
    noThread: 'Only chats opened by the console can get originals',
    missing: (id: unknown) => `No ${id} in the asset library`,
    unreadable: (name: unknown, reason: unknown) =>
      `Can't read the original of "${name}" (${reason}): the file in the asset library is missing or won't open. Ask the user to check this asset in the asset library; it only needs re-uploading if the original is really gone`,
    failed: (name: unknown, reason: unknown) =>
      `The original of "${name}" could not be placed (${reason}). Call again with the same arguments`,
    done: (name: unknown, file: unknown) =>
      `Original of "${name}" (read-only): ${file}\nOnly this chat can read it; copy it into the project before changing it. It is not added to the project`,
  },
})
