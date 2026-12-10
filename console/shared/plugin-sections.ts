const PLUGIN_SECTION_PREFIX = 'plugin:'

export function pluginSectionId(pluginId: string) {
  return `${PLUGIN_SECTION_PREFIX}${pluginId}`
}

export function sectionPluginId(sectionId: string) {
  return sectionId.startsWith(PLUGIN_SECTION_PREFIX) ? sectionId.slice(PLUGIN_SECTION_PREFIX.length) || null : null
}
