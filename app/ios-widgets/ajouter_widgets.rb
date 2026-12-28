# Ajoute l'extension Widgets (écran d'accueil de l'iPhone) au projet Xcode créé par Capacitor.
require 'xcodeproj'
proj = Xcodeproj::Project.open('App.xcodeproj')
app = proj.targets.find { |t| t.name == 'App' } or abort 'cible App introuvable'
exit 0 if proj.targets.any? { |t| t.name == 'Widgets' }
id_app = app.build_configurations.first.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] || 'com.tomparet.jarvis'
ext = proj.new_target(:app_extension, 'Widgets', :ios, '17.0', proj.products_group, :swift)
grp = proj.main_group.new_group('Widgets', 'Widgets')
src = grp.new_file('JarvisWidgets.swift')
grp.new_file('Info.plist')
ext.add_file_references([src])
%w[WidgetKit SwiftUI AppIntents].each { |f| ext.add_system_framework(f) }
ext.build_configurations.each do |c|
  s = c.build_settings
  s['INFOPLIST_FILE'] = 'Widgets/Info.plist'
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
  s['PRODUCT_BUNDLE_IDENTIFIER'] = "#{id_app}.widgets"
  s['PRODUCT_NAME'] = 'Widgets'
  s['SWIFT_VERSION'] = '5.0'
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '17.0'
  s['TARGETED_DEVICE_FAMILY'] = '1,2'
  s['SKIP_INSTALL'] = 'YES'
  s['APPLICATION_EXTENSION_API_ONLY'] = 'YES'
  s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  s['CODE_SIGNING_ALLOWED'] = 'NO'
  s['CODE_SIGNING_REQUIRED'] = 'NO'
end
app.add_dependency(ext)
phase = app.copy_files_build_phases.find { |p| p.name == 'Embed App Extensions' } || app.new_copy_files_build_phase('Embed App Extensions')
phase.symbol_dst_subfolder_spec = :plug_ins
bf = phase.add_file_reference(ext.product_reference, true)
bf.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
proj.save
puts 'Extension Widgets ajoutée ✓'
