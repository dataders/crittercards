extends SceneTree

const RunUI = preload("res://run_ui.gd")
const CardFace = preload("res://card_face.gd")

var failures: Array[String] = []
var actions: Array = []


func _initialize() -> void:
	_check_ui.call_deferred()


func _check_ui() -> void:
	root.size = Vector2i(640, 620)
	var ui := RunUI.new()
	root.add_child(ui)
	ui.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	ui.action_requested.connect(func(id: String, values: Dictionary) -> void: actions.append([id, values]))
	var hud := {
		"level": 3.0, "act": "The Drowned Canopy", "gold": 24.0,
		"players": [{"name": "Hudson", "hp": 12, "max_hp": 28, "statuses": [{"label": "Strength 4", "detail": "+4 damage per hit."}]}],
	}
	var card := {"id": "strike", "name": "Strike", "cost": "1", "text": "Deal 6 damage.", "type": "attack"}
	var model := {
		"screen": "reward", "title": "Level up", "key": 3, "hud": hud,
		"fields": [{"id": "cardId", "label": "Choose a card", "value": "", "options": [
			{"id": "", "label": "Skip card"}, {"id": "strike", "label": "Strike", "card": card},
		]}],
		"groups": [{"options": [{"id": "draft", "label": "Confirm reward"}]}],
	}
	ui.render(model)
	await process_frame
	_expect(ui._hud.visible and ui._scene.visible, "Vitals and options are visible during level-up")

	_expect(ui._hud.size.y <= 80, "The HUD stays compact with a long act name and numeric JSON values")
	var focus := root.gui_get_focus_owner()
	_expect(is_instance_valid(focus), "A choice screen receives keyboard focus")
	var face: Control = _action(ui, "cardId-strike")
	_expect(face is CardFace, "Reward uses the native card face")
	face.button_pressed = true
	face.pressed.emit()
	_expect(actions.is_empty(), "Selecting a reward card does not claim it")
	_expect(ui.find_children("*", "Label", true, false).any(func(label: Label) -> bool: return label.text == "Strike · 1 energy\nDeal 6 damage."), "Reward selection reveals the full rules without hover")
	var refreshed := model.duplicate()
	refreshed.status = "Partner chose a reward"
	ui.render(refreshed)
	_expect(_action(ui, "cardId-strike").button_pressed, "Card choice survives partner updates")
	_action(ui, "draft").pressed.emit()
	_expect(actions == [["draft", {"cardId": "strike"}]], "Confirm emits one action with the chosen reward")

	for screen in ["route", "camp", "shop"]:
		ui.render({"screen": screen, "title": screen.capitalize(), "hud": hud, "groups": [
			{"options": [{"id": "first", "label": "First choice", "description": "A route or shop choice."}]},
		]})
		await process_frame
		var first := _action(ui, "first")
		_expect(ui._hud.visible and first.is_visible_in_tree(), screen + " keeps the same HUD and reachable options")
		_expect(first.get_global_rect().end.x <= root.size.x, screen + " choice fits within the minimum viewport")

	ui.render({"screen": "shop", "hud": hud, "groups": [{"options": [
		{"id": "buy:strike", "label": "Buy Strike", "card": card},
		{"id": "buy:other", "label": "Buy other", "card": card, "disabled": true},
	]}]})
	var buy: Button = _action(ui, "buy:strike")
	var disabled_buy: Button = _action(ui, "buy:other")
	var before_buy := actions.size()
	ui._buy_drop(Vector2.ZERO, {"shop_action": "buy:other"}, buy, "buy:strike")
	ui._buy_drop(Vector2.ZERO, {"shop_action": "buy:other"}, disabled_buy, "buy:other")
	_expect(actions.size() == before_buy, "Invalid or unavailable merchant drop cannot buy")
	ui._buy_drop(Vector2.ZERO, {"shop_action": "buy:strike"}, buy, "buy:strike")
	buy.pressed.emit()
	_expect(actions.slice(before_buy) == [["buy:strike", {}], ["buy:strike", {}]], "Merchant click and valid drop submit the same action")

	var join := {"screen": "lobby", "key": "join", "fields": [{"id": "roomCode", "label": "Room code"}],
		"groups": [{"options": [{"id": "join", "label": "Join"}]}]}
	ui.render(join)
	var editor: LineEdit = ui._fields.roomCode.editor
	editor.text = "AB"
	editor.grab_focus()
	var waiting := join.duplicate()
	waiting.status = "Waiting for connection"
	ui.render(waiting)
	editor = ui._fields.roomCode.editor
	_expect(editor.text == "AB" and root.gui_get_focus_owner() == editor, "Live updates preserve text and keyboard focus")

	var battle_log: Array[String] = []
	for i in range(80):
		battle_log.append("Battle entry %d. Strike dealt damage to the rival." % i)
	var battle := {"screen": "combat", "hud": hud, "log": battle_log}
	ui.render(battle)
	_expect(ui._hud.visible and not ui._scene.visible, "Combat shows the HUD without an intercepting run panel")
	var log_button := _action(ui, "battle-log")
	log_button.grab_focus()
	log_button.pressed.emit()
	await process_frame
	await process_frame
	_expect(root.gui_get_focus_owner() == ui._modal_close, "Log moves keyboard focus to Close")
	var bar := ui._modal_scroll.get_v_scroll_bar()
	_expect(bar.max_value > bar.page, "Battle log overflows into a scrollable viewport")
	_expect(bar.value >= bar.max_value - bar.page - 2, "Battle log opens on the latest entries")
	ui._modal_scroll.scroll_vertical = 50
	var next_battle := battle.duplicate(true)
	next_battle.log.append("An additional combat action.")
	ui.render(next_battle)
	await process_frame
	await process_frame
	_expect(ui._modal_scroll.scroll_vertical == 50, "A new entry preserves a player's earlier scroll position")
	ui._modal_close.pressed.emit()
	_expect(root.gui_get_focus_owner() == _action(ui, "battle-log"), "Closing a refreshed log restores focus to its opener")
	ui.inspect("Draw pile", [card])
	_expect(ui._modal_body.find_children("*", "Button", true, false).any(func(node: Node) -> bool: return node is CardFace), "Draw inspection uses the reward card face")
	ui._modal_close.pressed.emit()
	ui.queue_free()
	await process_frame
	if failures.is_empty():
		print("Run UI check passed: HUD, route/camp/shop, draft, scroll and keyboard focus.")
	quit(0 if failures.is_empty() else 1)


func _action(ui: Control, id: String) -> BaseButton:
	for node in ui.find_children("*", "BaseButton", true, false):
		if node.get_meta("run_ui_focus", "") == id:
			return node
	push_error("Missing action " + id)
	return null


func _expect(condition: bool, description: String) -> void:
	if not condition:
		failures.append(description)
		push_error(description)
