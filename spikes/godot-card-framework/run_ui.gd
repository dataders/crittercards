extends Control

signal action_requested(id: String, values: Dictionary)
signal modal_changed(open: bool)

const CardFace = preload("res://card_face.gd")
const INK := Color("#131d20")
const PANEL := Color("#1c2a2c")
const LINE := Color("#45615d")
const GOLD := Color("#ffdb92")
const PAPER := Color("#f7eee0")
const MUTED := Color("#bfd1cb")

var _model: Dictionary = {}
var _fields: Dictionary = {}
var _title_backdrop := TextureRect.new()
var _root := VBoxContainer.new()
var _hud := PanelContainer.new()
var _scene := PanelContainer.new()
var _modal: Control
var _modal_scroll: ScrollContainer
var _modal_body: VBoxContainer
var _modal_kind := ""
var _modal_close: Button
var _return_focus: Control
var _return_focus_id := ""
var _recovery_code := ""
var _preferred_focus := ""
var _usable: Array[Control] = []


func _ready() -> void:
	resized.connect(_refresh_route_layout)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	theme = _make_theme()
	_title_backdrop.texture = preload("res://assets/title-woods.webp")
	_title_backdrop.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_title_backdrop.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	_title_backdrop.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_title_backdrop.modulate = Color(0.63, 0.63, 0.63)
	_title_backdrop.hide()
	add_child(_title_backdrop)
	_title_backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(_root)
	_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_root.add_theme_constant_override("separation", 0)
	_root.add_child(_hud)
	_root.add_child(_scene)
	_scene.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_scene.add_theme_stylebox_override("panel", _box(INK, INK, 0))
	_scene.hide()
	_hud.hide()


func render(model: Dictionary) -> void:
	if model == _model:
		return
	var prior_screen := str(_model.get("screen", ""))
	var next_screen := str(model.get("screen", ""))
	var same_screen: bool = prior_screen == next_screen and _model.get("key") == model.get("key")
	var focus := get_viewport().gui_get_focus_owner()
	_preferred_focus = str(focus.get_meta("run_ui_focus", "")) if is_instance_valid(focus) else ""
	var old_values := _values() if same_screen else {}
	if not same_screen:
		_close_modal(false)
	_model = model
	_title_backdrop.visible = next_screen == "title"
	_fields.clear()
	_usable.clear()
	_clear(_hud)
	_clear(_scene)
	_render_hud(model.get("hud", {}))
	if next_screen == "combat":
		var notice := str(model.get("status", ""))
		if notice.is_empty():
			_scene.hide()
		else:
			_scene.show()
			_scene.mouse_filter = Control.MOUSE_FILTER_IGNORE
			_scene.add_theme_stylebox_override("panel", StyleBoxEmpty.new())
			var message := _label(notice, 15, GOLD)
			message.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			message.vertical_alignment = VERTICAL_ALIGNMENT_TOP
			_scene.add_child(message)
	else:
		_scene.mouse_filter = Control.MOUSE_FILTER_STOP
		_scene.add_theme_stylebox_override("panel", StyleBoxEmpty.new() if next_screen == "title" else _box(INK, INK, 0))
		_scene.visible = not next_screen.is_empty()
		if _scene.visible:
			_render_scene(model, old_values)
	var recovery := _private_recovery_field(model)
	var code := str(recovery.get("value", ""))
	if not code.is_empty() and (_modal_kind != "recovery" or code != _recovery_code):
		_open_recovery(recovery)
	elif _modal_kind == "recovery" and code.is_empty():
		_close_modal()
	if is_instance_valid(_modal):
		_hud.hide()
		_scene.hide()
		if _modal_kind == "log":
			_render_log()
	else:
		_restore_focus(next_screen != "combat")


func has_modal() -> bool:
	return is_instance_valid(_modal)


func inspect(title: String, cards: Array) -> void:
	_open_modal(title, "cards")
	if cards.is_empty():
		_modal_body.add_child(_label("This pile is empty.", 16, MUTED))
		return
	var flow := _flow(_modal_body)
	for card: Dictionary in cards:
		var face := _card(card)
		face.pressed.connect(_show_tooltip.bind(card))
		flow.add_child(face)


func _render_hud(model: Dictionary) -> void:
	_hud.visible = not model.is_empty()
	if not _hud.visible:
		return
	_hud.add_theme_stylebox_override("panel", _box(PANEL, LINE, 0))
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	_hud.add_child(_inset(row, 12, 4))
	var level := str(int(model.level)) if model.has("level") else ""
	if not level.is_empty():
		var act := str(model.get("act", ""))
		var region := _label("%s\nTrail %s" % [act, level] if not act.is_empty() else "Trail " + level, 14, GOLD)
		region.autowrap_mode = TextServer.AUTOWRAP_OFF
		region.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		row.add_child(region)
	for player: Dictionary in model.get("players", []):
		var name_and_level := str(player.get("name", "Player"))
		if player.has("level"):
			name_and_level += " · Lv " + str(int(player.level))
		var vitals := _button(name_and_level, "status-" + str(row.get_child_count()))
		var hp := int(player.get("hp", 0))
		var max_hp := maxi(int(player.get("max_hp", 1)), 1)
		if _model.get("screen") != "combat":
			vitals.text += "\n%d / %d HP" % [hp, max_hp]
		vitals.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var statuses: Array = player.get("statuses", [])
		var short: PackedStringArray = []
		var details: PackedStringArray = []
		for status: Dictionary in statuses:
			short.append(str(status.get("label", "")))
			details.append("%s\n%s" % [status.get("label", ""), status.get("detail", "")])
		if not short.is_empty():
			vitals.text += "  ·  " + ", ".join(short.slice(0, 2))
		vitals.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		vitals.tooltip_text = "%d / %d HP" % [hp, max_hp] + ("\n" + "\n\n".join(details) if not details.is_empty() else "")
		vitals.pressed.connect(_show_status.bind(str(player.get("name", "Player")), hp, max_hp, statuses))
		row.add_child(vitals)
	if model.has("gold"):
		var gold := _label("%d gold" % int(model.gold), 15, GOLD)
		gold.autowrap_mode = TextServer.AUTOWRAP_OFF
		gold.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		row.add_child(gold)
	if model.get("menu_available", false):
		var menu := _button("Menu", "menu")
		menu.pressed.connect(_submit.bind("menu"))
		row.add_child(menu)
	if model.get("recovery_available", false):
		var recovery := _button("Recovery", "room-code")
		recovery.pressed.connect(_submit.bind("room-code"))
		row.add_child(recovery)
	if not _model.get("log", []).is_empty():
		var log_button := _button("Log", "battle-log")
		log_button.tooltip_text = "Open the battle log"
		log_button.pressed.connect(_open_log)
		row.add_child(log_button)


func _render_scene(model: Dictionary, old_values: Dictionary) -> void:
	var layout := VBoxContainer.new()
	layout.add_theme_constant_override("separation", 5)
	_scene.add_child(_inset(layout, 18, 10))
	var heading := HBoxContainer.new()
	layout.add_child(heading)
	var portrait := str(model.get("portrait", ""))
	var portrait_path := "res://assets/%s.webp" % portrait
	if not portrait.is_empty() and ResourceLoader.exists(portrait_path):
		var image := TextureRect.new()
		image.texture = load(portrait_path)
		image.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		image.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		image.custom_minimum_size = Vector2(56, 56)
		heading.add_child(image)
	var title := _label(str(model.get("title", "")), 29, GOLD)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	if model.get("screen") == "title":
		title.add_theme_color_override("font_shadow_color", INK)
		title.add_theme_constant_override("shadow_offset_y", 2)
	heading.add_child(title)
	for note_key in ["subtitle", "status"]:
		var note := str(model.get(note_key, ""))
		if not note.is_empty():
			layout.add_child(_label(note, 16, GOLD if note_key == "status" else MUTED))
	var scroll := ScrollContainer.new()
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.follow_focus = true
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	layout.add_child(scroll)
	var body := VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 11)
	scroll.add_child(body)
	var pending := bool(model.get("pending", false))
	for field: Dictionary in model.get("fields", []):
		if str(field.get("id", "")) != "privateCode":
			_render_field(body, field, old_values)
	for group: Dictionary in model.get("groups", []):
		_render_group(body, group, pending)


func _render_field(body: Container, field: Dictionary, old_values: Dictionary) -> void:
	var id := str(field.id)
	var label := str(field.get("label", ""))
	body.add_child(_label(label, 17, PAPER))
	var value := str(old_values.get(id, field.get("value", "")))
	if field.has("options"):
		var options: Array = field.options
		var available: Array = options.map(func(option: Dictionary) -> String: return str(option.id))
		if value not in available:
			value = str(field.get("value", ""))
		if options.any(func(option: Dictionary) -> bool: return option.has("card")):
			_render_card_field(body, id, value, options)
		else:
			_render_option_field(body, id, value, options)
		return
	var editor: Control
	var readonly := bool(field.get("readonly", false))
	if field.get("multiline", false):
		var multiline := TextEdit.new()
		multiline.text = str(field.get("value", "")) if readonly else value
		multiline.editable = not readonly
		multiline.custom_minimum_size.y = 84
		editor = multiline
	else:
		var single_line := LineEdit.new()
		single_line.text = value
		single_line.editable = not readonly
		single_line.max_length = int(field.get("max_length", 0))
		single_line.custom_minimum_size.y = 38
		editor = single_line
	editor.set_meta("run_ui_focus", id)
	editor.tooltip_text = label
	body.add_child(editor)
	_usable.append(editor)
	_fields[id] = {"editor": editor, "readonly": readonly}


func _render_option_field(body: Container, id: String, value: String, options: Array) -> void:
	var select := OptionButton.new()
	select.set_meta("run_ui_focus", id)
	_usable.append(select)
	select.custom_minimum_size.y = 38
	var detail := _label("", 15, MUTED)
	var selected := 0
	for index in options.size():
		var option: Dictionary = options[index]
		select.add_item(str(option.label))
		select.set_item_metadata(index, str(option.id))
		select.set_item_tooltip(index, str(option.get("description", "")))
		if str(option.id) == value:
			selected = index
	select.select(selected)
	_update_option_detail(selected, options, detail)
	select.item_selected.connect(_update_option_detail.bind(options, detail))
	body.add_child(select)
	body.add_child(detail)
	_fields[id] = {"editor": select}


func _update_option_detail(index: int, options: Array, label: Label) -> void:
	label.text = str(options[index].get("description", "")) if index >= 0 and index < options.size() else ""
	label.visible = not label.text.is_empty()


func _render_card_field(body: Container, id: String, value: String, options: Array) -> void:
	var flow := _flow(body)
	var buttons := ButtonGroup.new()
	var details := _label("", 15, MUTED)
	body.add_child(details)
	_fields[id] = {"value": value}
	for option: Dictionary in options:
		var option_id := str(option.id)
		var control: BaseButton
		if option.has("card"):
			control = _card(option.card)
		else:
			control = _button(str(option.label), id + "-" + option_id)
		control.set_meta("run_ui_focus", id + "-" + option_id)
		control.toggle_mode = true
		control.button_group = buttons
		control.button_pressed = option_id == value
		if control is CardFace:
			control.toggled.connect(_mark_card.bind(control))
			_mark_card(control.button_pressed, control)
		control.pressed.connect(_choose_card.bind(id, option, details))
		flow.add_child(control)
		if option_id == value:
			_show_card_choice(option, details)


func _choose_card(id: String, option: Dictionary, details: Label) -> void:
	_fields[id]["value"] = str(option.id)
	_show_card_choice(option, details)


func _show_card_choice(option: Dictionary, details: Label) -> void:
	var card: Dictionary = option.get("card", {})
	details.visible = not card.is_empty()
	if details.visible:
		var cost := str(card.get("cost", ""))
		var energy := "All remaining energy" if cost == "X" else "%s energy" % cost
		details.text = "%s · %s\n%s" % [card.get("name", option.label), energy, card.get("detail", card.get("text", ""))]


func _mark_card(chosen: bool, card: BaseButton) -> void:
	var default_frame := card.get_theme_stylebox("pressed" if chosen else "disabled") as StyleBoxFlat
	var frame := default_frame.duplicate() as StyleBoxFlat
	if chosen:
		frame.border_color = GOLD
		frame.set_border_width_all(3)
	card.add_theme_stylebox_override("normal", frame)
	if chosen:
		card.add_theme_stylebox_override("pressed", frame)


func _render_routes(body: Container, options: Array, pending: bool) -> void:
	var grid := GridContainer.new()
	grid.name = "RouteChoices"
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", 14)
	grid.add_theme_constant_override("v_separation", 10)
	body.add_child(grid)
	grid.resized.connect(_fit_route_grid.bind(grid))

	for option: Dictionary in options:
		grid.add_child(_route_card(option, pending))
	_fit_route_grid(grid)


func _refresh_route_layout() -> void:
	for grid: GridContainer in _scene.find_children("RouteChoices*", "GridContainer", true, false):
		_fit_route_grid(grid)


func _fit_route_grid(grid: GridContainer) -> void:
	var narrow_portrait := grid.size.x < 710.0 and size.y > grid.size.x * 1.42
	var next_columns := 2 if grid.size.x >= 510.0 and not narrow_portrait else 1
	if grid.columns != next_columns:
		grid.columns = next_columns
	var shared_height := 165.0
	var font_boost := 4 if narrow_portrait else 0
	for card: Button in grid.get_children():
		if card.get_meta("route_font_boost", 0) != font_boost:
			card.set_meta("route_font_boost", font_boost)
			for line: Label in card.find_children("*", "Label", true, false):
				if line.has_meta("route_font_size"):
					line.add_theme_font_size_override("font_size", int(line.get_meta("route_font_size")) + font_boost)
		# Fight rows have intrinsic heights. Mystery wraps into its reserved text area.
		if card.get_meta("mystery_route", false):
			continue
		var content: Control = card.get_child(0)
		shared_height = maxf(shared_height, content.get_combined_minimum_size().y)
	for card: Button in grid.get_children():
		if not is_equal_approx(card.custom_minimum_size.y, shared_height):
			card.custom_minimum_size.y = shared_height


func _route_card(option: Dictionary, pending: bool) -> Button:
	var route: Dictionary = option.route
	var id := str(option.id)
	var title := str(option.label)
	var kind := str(route.get("kind", "Fight"))
	var mystery := kind.to_lower() == "mystery" or id == "route:mystery"
	var action := _button("", id)
	action.set_meta("mystery_route", mystery)
	action.disabled = pending or bool(option.get("disabled", false))
	action.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	action.custom_minimum_size = Vector2(242, 165)
	action.pressed.connect(_submit.bind(id))

	var accent := Color("#cbded3")
	if mystery:
		accent = Color("#d9c7ff")
	elif kind.to_lower() in ["elite", "boss", "trial", "hard"]:
		accent = GOLD
	action.add_theme_stylebox_override("normal", _box(Color("#1a2b2c"), LINE, 10))
	action.add_theme_stylebox_override("hover", _box(Color("#25413c"), MUTED, 10))
	action.add_theme_stylebox_override("pressed", _box(Color("#324e43"), accent, 10))
	action.add_theme_stylebox_override("disabled", _box(PANEL, LINE.darkened(0.25), 10))
	var focus := _box(Color.TRANSPARENT, GOLD, 10)
	focus.set_border_width_all(3)
	action.add_theme_stylebox_override("focus", focus)

	var content := VBoxContainer.new()
	content.add_theme_constant_override("separation", 4)
	var margin := _inset(content, 12, 8)
	action.add_child(margin)
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	# The entire card is one focusable, clickable route.
	margin.mouse_behavior_recursive = Control.MOUSE_BEHAVIOR_DISABLED

	var header := HBoxContainer.new()
	var name_label := _route_line(title, 22, PAPER)
	name_label.name = "RouteName"
	name_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(name_label)
	if not mystery:
		var kind_label := _label(kind, 14, accent)
		kind_label.autowrap_mode = TextServer.AUTOWRAP_OFF
		kind_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		header.add_child(kind_label)
	content.add_child(header)

	var details := PackedStringArray([title, kind])
	var description := str(option.get("description", "")).strip_edges()
	var summary := HBoxContainer.new()
	var reward := str(route.get("reward", ""))
	var reward_label := _route_line(reward, 15, MUTED)
	reward_label.name = "RouteReward"
	reward_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	summary.add_child(reward_label)
	if not reward.is_empty():
		details.append(reward)
	if route.has("gold"):
		var payout := "%d gold" % int(route.gold)
		var payout_label := _label(payout, 15, GOLD)
		payout_label.name = "RoutePayout"
		payout_label.autowrap_mode = TextServer.AUTOWRAP_OFF
		summary.add_child(payout_label)
		details.append(payout)
	content.add_child(summary)

	if mystery:
		var info := VBoxContainer.new()
		var mystery_panel := PanelContainer.new()
		mystery_panel.add_theme_stylebox_override("panel", _box(Color("#222933"), LINE, 7))
		mystery_panel.add_child(info)
		if description.is_empty():
			description = "Rivals are revealed if you find a fight."
		info.add_child(_label("Unknown rivals", 17, accent))
		var mystery_copy := _label(description, 16, PAPER)
		mystery_copy.custom_minimum_size.y = 62
		mystery_copy.max_lines_visible = 3
		info.add_child(mystery_copy)
		content.add_child(mystery_panel)
		details.append("Unknown rivals")
		details.append(description)
	elif not description.is_empty():
		details.append(description)

	for rival: Dictionary in route.get("rivals", []):
		_add_route_rival(content, rival, details)
	action.tooltip_text = "\n".join(details)
	action.accessibility_name = ". ".join(details)
	return action


func _add_route_rival(content: VBoxContainer, rival: Dictionary, details: PackedStringArray) -> void:
	var panel := PanelContainer.new()
	panel.name = "Rival"
	var style := _box(Color("#132123"), LINE.darkened(0.27), 6)
	style.content_margin_top = 3
	style.content_margin_bottom = 3
	panel.add_theme_stylebox_override("panel", style)
	content.add_child(panel)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 9)
	panel.add_child(row)
	var animal := str(rival.get("animal", ""))
	var path := "res://assets/%s.webp" % animal
	if not animal.is_empty() and ResourceLoader.exists(path):
		var portrait := TextureRect.new()
		portrait.name = "RivalPortrait"
		portrait.texture = load(path)
		portrait.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		portrait.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		portrait.custom_minimum_size = Vector2(42, 42)
		portrait.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		row.add_child(portrait)

	var copy := VBoxContainer.new()
	copy.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	copy.add_theme_constant_override("separation", 0)
	row.add_child(copy)
	var rival_name := str(rival.get("name", ""))
	var name_label := _route_line(rival_name, 16, PAPER)
	name_label.name = "RivalName"
	copy.add_child(name_label)
	var stats := PackedStringArray(["%d HP" % int(rival.get("hp", 0))])
	var element := str(rival.get("element", ""))
	if not element.is_empty():
		stats.append(element)
	stats.append("%d Block" % int(rival.get("block", 0)))
	var stat_line := " · ".join(stats)
	var stat_label := _route_line(stat_line, 14, MUTED)
	stat_label.name = "RivalStats"
	copy.add_child(stat_label)
	details.append("%s · %s" % [rival_name, stat_line])

	var matchups: Array = rival.get("matchups", [])
	if matchups.is_empty():
		return
	var affinity := GridContainer.new()
	affinity.columns = 2
	affinity.add_theme_constant_override("h_separation", 9)
	affinity.add_theme_constant_override("v_separation", 0)
	copy.add_child(affinity)
	for matchup: Dictionary in matchups:
		var label := str(matchup.get("label", ""))
		var multiplier := float(matchup.get("multiplier", 1.0))
		var ink := MUTED
		if multiplier > 1.0:
			ink = Color("#bae5b6")
		elif multiplier < 1.0:
			ink = Color("#f4c7a6")
		var line := _route_line(label, 13, ink)
		line.name = "Matchup%d" % affinity.get_child_count()
		line.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		affinity.add_child(line)
		details.append(str(matchup.get("detail", label)))


func _route_line(value: String, font_size: int, color: Color) -> Label:
	var line := _label(value, font_size, color)
	line.set_meta("route_font_size", font_size)
	line.autowrap_mode = TextServer.AUTOWRAP_OFF
	line.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	return line


func _render_group(body: Container, model: Dictionary, pending: bool) -> void:
	var options: Array = model.get("options", [])
	if not options.is_empty() and options.all(func(option: Dictionary) -> bool: return option.has("route")):
		_render_routes(body, options, pending)
		return
	if not str(model.get("title", "")).is_empty():
		body.add_child(_label(str(model.title), 20, GOLD))
	if not str(model.get("description", "")).is_empty():
		body.add_child(_label(str(model.description), 15, MUTED))
	var flow := _flow(body)
	for option: Dictionary in options:
		var id := str(option.id)
		var label := str(option.label)
		var detail := str(option.get("description", ""))
		var blocked := pending or bool(option.get("disabled", false))
		if option.has("card"):
			var card_column := VBoxContainer.new()
			flow.add_child(card_column)
			var artwork := _card(option.card)
			artwork.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
			artwork.pressed.connect(_show_tooltip.bind(option.card))
			card_column.add_child(artwork)
			var buy := _button(label, id)
			buy.disabled = blocked
			buy.tooltip_text = detail
			buy.accessibility_name = detail if not detail.is_empty() else label
			buy.pressed.connect(_submit.bind(id))
			card_column.add_child(buy)
			if id.begins_with("buy:") and not blocked:
				artwork.set_drag_forwarding(_begin_shop_drag.bind(artwork, id), Callable(), Callable())
				buy.set_drag_forwarding(Callable(), _can_buy_drop.bind(buy, id), _buy_drop.bind(buy, id))
		else:
			var action := _button(label + ("\n" + detail if not detail.is_empty() else ""), id)
			action.disabled = blocked
			action.tooltip_text = detail
			action.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			if option.get("tone", "") == "primary":
				action.add_theme_stylebox_override("normal", _box(Color("#344d42"), GOLD))
			action.custom_minimum_size.x = 184 if not detail.is_empty() else 104
			action.custom_minimum_size.y = 54 if not detail.is_empty() else 38
			action.pressed.connect(_submit.bind(id))
			flow.add_child(action)


func _values() -> Dictionary:
	var values := {}
	for id: String in _fields:
		var field: Dictionary = _fields[id]
		var editor: Control = field.get("editor")
		if field.has("value"):
			values[id] = field.value
		elif editor is OptionButton and editor.selected >= 0:
			values[id] = editor.get_item_metadata(editor.selected)
		elif is_instance_valid(editor) and not field.get("readonly", false):
			values[id] = editor.text
	return values


func _begin_shop_drag(at: Vector2, face: CardFace, id: String) -> Dictionary:
	face.set_drag_preview(face._make_drag_preview(at))
	return {"shop_action": id}


func _can_buy_drop(_position: Vector2, value: Variant, buy: Button, id: String) -> bool:
	return not buy.disabled and value is Dictionary and value.get("shop_action") == id


func _buy_drop(position: Vector2, value: Variant, buy: Button, id: String) -> void:
	if _can_buy_drop(position, value, buy, id):
		_submit(id)


func _submit(id: String) -> void:
	if not _model.get("pending", false):
		action_requested.emit(id, _values())


func _private_recovery_field(model: Dictionary) -> Dictionary:
	for field: Dictionary in model.get("fields", []):
		if field.get("id", "") == "privateCode" and field.get("readonly", false):
			return field
	return {}


func _open_recovery(field: Dictionary) -> void:
	_open_modal(str(field.get("label", "Private room recovery code")), "recovery")
	_recovery_code = str(field.value)
	_modal_body.add_child(_label(str(field.get("description", "Keep this code private.")), 16, MUTED))
	var text := TextEdit.new()
	text.text = _recovery_code
	text.custom_minimum_size.y = 136
	text.editable = false
	_modal_body.add_child(text)
	var copy := _button("Copy private code", "copy-room-code")
	copy.pressed.connect(_submit.bind("copy-room-code"))
	_modal_body.add_child(copy)


func _dismiss_modal() -> void:
	var was_recovery := _modal_kind == "recovery"
	_close_modal()
	if was_recovery:
		_submit("room-code")


func _open_log() -> void:
	_open_modal("Battle log", "log")
	_render_log()
	_scroll_log_to_end.call_deferred()


func _render_log() -> void:
	var entries: Array = _model.get("log", [])
	var scrollbar := _modal_scroll.get_v_scroll_bar()
	var at_end := scrollbar.value >= scrollbar.max_value - scrollbar.page - 2
	var prior := _modal_scroll.scroll_vertical
	_clear(_modal_body)
	for entry: Variant in entries:
		_modal_body.add_child(_label(str(entry), 16, PAPER))
	_restore_log_scroll.call_deferred(at_end, prior)


func _restore_log_scroll(at_end: bool, previous: int) -> void:
	if _modal_kind == "log":
		if at_end:
			_scroll_log_to_end()
		else:
			_modal_scroll.scroll_vertical = previous


func _scroll_log_to_end() -> void:
	if _modal_kind == "log":
		_modal_scroll.scroll_vertical = int(_modal_scroll.get_v_scroll_bar().max_value)


func _show_status(name: String, hp: int, max_hp: int, statuses: Array) -> void:
	_open_modal(name, "status")
	_modal_body.add_child(_label("%d / %d HP" % [hp, max_hp], 19, GOLD))
	for status: Dictionary in statuses:
		_modal_body.add_child(_label(str(status.get("label", "")), 18, PAPER))
		_modal_body.add_child(_label(str(status.get("detail", "")), 16, MUTED))


func _show_tooltip(card: Dictionary) -> void:
	var rules := str(card.get("detail", card.get("tooltip", card.get("text", ""))))
	# A tall inspection card may be cut off by the viewport. Its own tooltip still
	# works on hover, while a click or gamepad confirm opens the full card text.
	if _modal_kind == "cards":
		var old_detail := _modal_body.get_node_or_null("CardDetails")
		if is_instance_valid(old_detail):
			_modal_body.remove_child(old_detail)
			old_detail.queue_free()

		var detail := _label("%s\n%s" % [card.get("name", ""), rules], 17, PAPER)
		detail.name = "CardDetails"
		_modal_body.add_child(detail)
		_modal_body.move_child(detail, 0)
		_modal_scroll.scroll_vertical = 0
	else:
		_open_modal(str(card.get("name", "")), "card")
		_modal_body.add_child(_card(card))
		_modal_body.add_child(_label(rules, 17, PAPER))


func _open_modal(title: String, kind: String) -> void:
	_close_modal()
	_return_focus = get_viewport().gui_get_focus_owner()
	_return_focus_id = str(_return_focus.get_meta("run_ui_focus", "")) if is_instance_valid(_return_focus) else ""
	_modal_kind = kind
	var overlay := ColorRect.new()
	overlay.color = Color(0.02, 0.04, 0.04, 0.9)
	add_child(overlay)
	overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_modal = overlay
	if _scene.visible:
		_scene.hide()
	_hud.hide()
	var shell := PanelContainer.new()
	overlay.add_child(shell)
	shell.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT, Control.PRESET_MODE_KEEP_SIZE)
	shell.offset_left = 26
	shell.offset_top = 22
	shell.offset_right = -26
	shell.offset_bottom = -22
	shell.add_theme_stylebox_override("panel", _box(INK, LINE, 10))
	var frame := VBoxContainer.new()
	shell.add_child(_inset(frame, 14, 12))
	var heading := HBoxContainer.new()
	frame.add_child(heading)
	var label := _label(title, 24, GOLD)
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	heading.add_child(label)
	_modal_close = _button("Close", "modal-close")
	_modal_close.pressed.connect(_dismiss_modal)
	heading.add_child(_modal_close)
	_modal_scroll = ScrollContainer.new()
	_modal_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_modal_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_modal_scroll.follow_focus = true
	frame.add_child(_modal_scroll)
	_modal_body = VBoxContainer.new()
	_modal_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_modal_body.add_theme_constant_override("separation", 9)
	_modal_scroll.add_child(_modal_body)
	_modal_close.grab_focus()
	modal_changed.emit(true)


func _close_modal(restore: bool = true) -> void:
	if not is_instance_valid(_modal):
		return
	remove_child(_modal)
	_modal.queue_free()
	_modal = null
	_modal_kind = ""
	_hud.visible = not _model.get("hud", {}).is_empty()
	var screen := str(_model.get("screen", ""))
	_scene.visible = not screen.is_empty() and (screen != "combat" or not str(_model.get("status", "")).is_empty())
	if restore:
		if is_instance_valid(_return_focus) and _return_focus.is_visible_in_tree():
			_return_focus.grab_focus()
		else:
			_preferred_focus = _return_focus_id
			_restore_focus(screen != "combat")
	_return_focus = null
	_return_focus_id = ""
	_recovery_code = ""
	modal_changed.emit(false)


func _input(event: InputEvent) -> void:
	if not is_instance_valid(_modal):
		return
	if event.is_action_pressed("ui_cancel"):
		_dismiss_modal()
		get_viewport().set_input_as_handled()
	elif event.is_action_pressed("ui_focus_next") or event.is_action_pressed("ui_focus_prev"):
		var controls: Array[Control] = [_modal_close]
		for child in _modal_body.find_children("*", "Control", true, false):
			if child.is_visible_in_tree() and (child is TextEdit or child is BaseButton and not child.disabled):
				controls.append(child)
		var index := controls.find(get_viewport().gui_get_focus_owner())
		var direction := -1 if event.is_action_pressed("ui_focus_prev") else 1
		controls[posmod(index + direction, controls.size())].grab_focus()
		get_viewport().set_input_as_handled()


func _restore_focus(allow_first: bool) -> void:
	for control in _usable:
		if not control.is_visible_in_tree() or control is BaseButton and control.disabled:
			continue
		if str(control.get_meta("run_ui_focus", "")) == _preferred_focus:
			control.grab_focus()
			return
	if allow_first:
		for control in _usable:
			if control.is_visible_in_tree() and (not control is BaseButton or not control.disabled):
				control.grab_focus()
				return


func _card(model: Dictionary) -> BaseButton:
	var face := CardFace.new()
	face.show_card(model)
	_usable.append(face)
	return face


func _button(label: String, id: String) -> Button:
	var button := Button.new()
	button.text = label
	button.set_meta("run_ui_focus", id)
	button.custom_minimum_size.y = 34
	_usable.append(button)
	return button


func _label(value: String, size: int, color: Color) -> Label:
	var label := Label.new()
	label.text = value
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	label.add_theme_font_size_override("font_size", size)
	label.add_theme_color_override("font_color", color)
	return label


func _flow(parent: Container) -> HFlowContainer:
	var flow := HFlowContainer.new()
	flow.add_theme_constant_override("h_separation", 10)
	flow.add_theme_constant_override("v_separation", 10)
	parent.add_child(flow)
	return flow


func _inset(content: Control, horizontal: int, vertical: int) -> MarginContainer:
	var margins := MarginContainer.new()
	margins.add_theme_constant_override("margin_left", horizontal)
	margins.add_theme_constant_override("margin_right", horizontal)
	margins.add_theme_constant_override("margin_top", vertical)
	margins.add_theme_constant_override("margin_bottom", vertical)
	margins.add_child(content)
	return margins


func _clear(container: Node) -> void:
	for node in container.get_children():
		container.remove_child(node)
		node.queue_free()


func _box(fill: Color, border: Color, radius: int = 6) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = fill
	style.border_color = border
	style.set_border_width_all(1)
	style.set_corner_radius_all(radius)
	style.content_margin_left = 10
	style.content_margin_right = 10
	style.content_margin_top = 5
	style.content_margin_bottom = 5
	return style


func _make_theme() -> Theme:
	var result := Theme.new()
	result.default_font_size = 16
	for kind in ["Button", "OptionButton"]:
		result.set_color("font_color", kind, PAPER)
		result.set_color("font_hover_color", kind, PAPER)
		result.set_color("font_pressed_color", kind, GOLD)
		result.set_color("font_disabled_color", kind, Color("#aab6ad"))
		result.set_stylebox("normal", kind, _box(PANEL, LINE))
		result.set_stylebox("hover", kind, _box(Color("#2c423e"), MUTED))
		result.set_stylebox("pressed", kind, _box(Color("#334942"), GOLD))
		result.set_stylebox("disabled", kind, _box(INK, LINE))
		var focus := _box(Color.TRANSPARENT, GOLD)
		focus.set_border_width_all(3)
		result.set_stylebox("focus", kind, focus)
	return result
