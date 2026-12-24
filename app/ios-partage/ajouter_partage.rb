# Ajoute l'extension « Transfert Express » (menu Partager) au projet Xcode créé par Capacitor.
require 'xcodeproj'
proj = Xcodeproj::Project.open('App.xcodeproj')
app = proj.targets.find { |t| t.name == 'App' } or abort 'cible App introuvable'
exit 0 if proj.targets.any? { |t| t.name == 'Partage' }
id_app = app.build_configurations.first.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] || 'com.tomparet.jarvis'
puts "App : #{id_app}"

ext = proj.new_target(:app_extension, 'Partage', :ios, '15.0', proj.products_group, :swift)
grp = proj.main_group.new_group('Partage', 'Partage')
src = grp.new_file('ShareViewController.swift')
grp.new_file('Info.plist')
ext.add_file_references([src])
ext.build_configurations.each do |c|
  s = c.build_settings
  s['INFOPLIST_FILE'] = 'Partage/Info.plist'
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
  s['PRODUCT_BUNDLE_IDENTIFIER'] = "#{id_app}.partage"
  s['PRODUCT_NAME'] = 'Partage'
  s['SWIFT_VERSION'] = '5.0'
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '15.0'
  s['TARGETED_DEVICE_FAMILY'] = '1,2'
  s['SKIP_INSTALL'] = 'YES'
  s['APPLICATION_EXTENSION_API_ONLY'] = 'YES'
  s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  s['CODE_SIGNING_ALLOWED'] = 'NO'
  s['CODE_SIGNING_REQUIRED'] = 'NO'
end
app.add_dependency(ext)
phase = app.new_copy_files_build_phase('Embed App Extensions')
phase.symbol_dst_subfolder_spec = :plug_ins
bf = phase.add_file_reference(ext.product_reference, true)
bf.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
proj.save
puts 'Extension Partage ajoutée ✓'
