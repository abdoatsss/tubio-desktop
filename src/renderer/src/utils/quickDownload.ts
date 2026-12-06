import { chooseByPreset, formatDownloadFilename, pickSimpleDownloadChoices } from '@shared/downloadNaming'
import type { AppSettings, VideoCardItem } from '@shared/types'

/**
 * Starts a download straight away with the remembered quality (no dialog).
 * Returns the quality label that was used, e.g. "1080p" or "Audio only".
 */
export async function startQuickDownload(
  profileId: string,
  video: VideoCardItem,
  settings: AppSettings
): Promise<string> {
  const inspection = await window.tubio.inspectDownload(profileId, video.id)
  const choices = pickSimpleDownloadChoices(inspection.videoOptions, inspection.audioOptions)
  const choice =
    video.downloadKind === 'music'
      ? choices.find((c) => c.kind === 'audio' && c.container === 'm4a') ??
        choices.find((c) => c.kind === 'audio') ??
        chooseByPreset(choices, settings.defaultDownloadQuality)
      : chooseByPreset(choices, settings.defaultDownloadQuality)
  if (!choice) throw new Error('This video can’t be downloaded.')
  await window.tubio.startDownload({
    profileId,
    videoId: video.id,
    kind: choice.kind,
    videoItag: choice.videoItag,
    audioItag: choice.audioItag,
    container: choice.container,
    qualityLabel: video.downloadKind === 'music' ? 'Audio + Cover' : choice.label,
    preferredThumbnailUrl: video.downloadKind === 'music' ? video.thumbnailUrl : undefined,
    subtitleLangs: [],
    destinationFolder: settings.downloadFolder,
    filename: formatDownloadFilename(
      settings.filenamePattern,
      { title: inspection.title, channelName: inspection.channelName, qualityLabel: choice.label },
      choice.container
    )
  })
  return choice.label
}
